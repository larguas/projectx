"""P09 — API de contrôle locale : sécurité + endpoints via client ASGI.

Le cœur est branché sur le faux backend in-process (ASGITransport) et un
capteur synthétique ; l'API est testée par httpx sur la même boucle que le
cœur (le lifespan n'est pas exécuté par ASGITransport : on démarre/arrête le
cœur explicitement). L'événement SSE seul passe par ``TestClient`` (ASGI
streaming) et les WebSocket dans ``test_control_ws_p09.py``.
"""

from __future__ import annotations

import asyncio
import json
import time
from collections.abc import AsyncIterator, Callable, Coroutine
from typing import Any

import httpx
import pytest
from fastapi import FastAPI
from starlette.testclient import TestClient

from emg_agent.adapters.synthetic import SyntheticAdapter
from emg_agent.authentication.token_store import TokenStore
from emg_agent.config import load_config
from emg_agent.control.api import create_app
from emg_agent.control.core import AgentCore
from fake_backend.app import FakeBackendState
from fake_backend.app import create_app as create_fake
from fake_backend.clock import FakeClock

TOKEN = "test-control-token"
BASE = "http://fake-backend"


def _login_sleep(fake_clock: FakeClock) -> Callable[[float], Coroutine[Any, Any, None]]:
    """Sleep du flux device code : avance l'horloge simulée (pas d'attente réelle)."""

    async def _sleep(seconds: float) -> None:
        fake_clock.advance(seconds)
        await asyncio.sleep(0)

    return _sleep


@pytest.fixture()
def fake_app(fake_state: FakeBackendState) -> FastAPI:
    """Une seule instance du faux backend : le catalogue (athlètes, setups) est
    local à chaque ``create_app()``, donc cœur et client direct doivent
    partager la même instance."""
    return create_fake(state=fake_state)


@pytest.fixture()
async def core(fake_clock: FakeClock, fake_app: FastAPI) -> AsyncIterator[AgentCore]:
    settings = load_config(api_base_url=BASE)
    agent = AgentCore(
        settings,
        adapters=(SyntheticAdapter(num_frames=None),),
        http_transport=httpx.ASGITransport(app=fake_app),
        token_store=TokenStore(BASE, insecure_file_store=True),
        login_sleep=_login_sleep(fake_clock),
        login_now=fake_clock.now,
    )
    await agent.start()
    try:
        yield agent
    finally:
        await agent.shutdown()


@pytest.fixture()
async def api(core: AgentCore) -> AsyncIterator[httpx.AsyncClient]:
    app = create_app(core, token=TOKEN)
    transport = httpx.ASGITransport(app=app)
    async with httpx.AsyncClient(
        transport=transport,
        base_url="http://127.0.0.1",
        headers={"Authorization": f"Bearer {TOKEN}"},
        timeout=15.0,
    ) as client:
        yield client


@pytest.fixture()
async def backend(fake_app: FastAPI) -> AsyncIterator[httpx.AsyncClient]:
    """Client direct sur le faux backend (catalogue, approbations…)."""
    transport = httpx.ASGITransport(app=fake_app)
    async with httpx.AsyncClient(transport=transport, base_url=BASE, timeout=10.0) as client:
        yield client


# -- sécurité -----------------------------------------------------------------


async def test_reject_missing_and_bad_token(core: AgentCore) -> None:
    app = create_app(core, token=TOKEN)
    transport = httpx.ASGITransport(app=app)
    async with httpx.AsyncClient(transport=transport, base_url="http://127.0.0.1") as no_token:
        assert (await no_token.get("/v1/status")).status_code == 401
    async with httpx.AsyncClient(
        transport=transport,
        base_url="http://127.0.0.1",
        headers={"Authorization": "Bearer mauvais"},
    ) as bad_token:
        assert (await bad_token.get("/v1/status")).status_code == 401


async def test_reject_foreign_host(core: AgentCore) -> None:
    app = create_app(core, token=TOKEN)
    transport = httpx.ASGITransport(app=app)
    async with httpx.AsyncClient(
        transport=transport,
        base_url="http://evil.example",
        headers={"Authorization": f"Bearer {TOKEN}"},
    ) as client:
        resp = await client.get("/v1/status")
    assert resp.status_code == 403


async def test_reject_foreign_and_empty_origin(core: AgentCore, api: httpx.AsyncClient) -> None:
    resp = await api.get("/v1/status", headers={"Origin": "http://evil.example"})
    assert resp.status_code == 403
    resp = await api.get("/v1/status", headers={"Origin": ""})
    assert resp.status_code == 403
    # Origine loopback autorisée (UI embarquée P12).
    resp = await api.get("/v1/status", headers={"Origin": "http://127.0.0.1"})
    assert resp.status_code == 200
    # Origine de la coque native (P17) — celle que le plugin HTTP ajoute.
    resp = await api.get("/v1/status", headers={"Origin": "tauri://localhost"})
    assert resp.status_code == 200


# -- statut & diagnostics -------------------------------------------------------


async def test_status_aggregate(api: httpx.AsyncClient) -> None:
    body = (await api.get("/v1/status")).json()
    for key in (
        "connection",
        "clock_skew_ms",
        "server",
        "auth",
        "sensors",
        "session",
        "outbox",
        "quality",
    ):
        assert key in body, key
    assert body["connection"] in ("online", "offline", "reauth_required")
    assert body["auth"]["logged_in"] is False
    assert body["session"] is None
    assert "pending_blocks" in body["outbox"]


async def test_diagnostics_export_has_no_secrets(api: httpx.AsyncClient) -> None:
    resp = await api.get("/v1/diagnostics/export")
    assert resp.status_code == 200
    body = resp.json()
    assert set(body) >= {"version", "status", "events"}
    text = json.dumps(body)
    assert TOKEN not in text


# -- événements (SSE) -------------------------------------------------------------


def test_events_sse_delivers_bus_events(
    fake_state: FakeBackendState, fake_clock: FakeClock
) -> None:
    """SSE : ``httpx.ASGITransport`` ne stream pas (corps tamponné jusqu'à la
    fin de l'app) → ``TestClient``, dont le portail exécute le lifespan (le
    cœur démarre/s'arrête sur la boucle du portail). L'événement déclencheur
    est le code device, lancé via l'API elle-même.
    """
    settings = load_config(api_base_url=BASE)
    core = AgentCore(
        settings,
        adapters=(SyntheticAdapter(num_frames=None),),
        http_transport=httpx.ASGITransport(app=create_fake(state=fake_state)),
        token_store=TokenStore(BASE, insecure_file_store=True),
        login_sleep=_login_sleep(fake_clock),
        login_now=fake_clock.now,
    )
    app = create_app(core, token=TOKEN)
    auth = {"Authorization": f"Bearer {TOKEN}"}
    # base_url loopback : le contrôle de ``Host`` exige 127.0.0.1/localhost.
    with TestClient(app, base_url="http://127.0.0.1") as tc:
        with tc.stream("GET", "/v1/events", headers=auth) as resp:
            assert resp.status_code == 200
            assert resp.headers["content-type"].startswith("text/event-stream")
            lines = resp.iter_lines()
            assert next(lines).startswith("retry:")
            assert tc.post("/v1/auth/login", headers=auth).status_code == 200
            got: dict[str, Any] | None = None
            deadline = time.monotonic() + 20.0
            for line in lines:
                if line.startswith("data:"):
                    got = json.loads(line.removeprefix("data: "))
                    break
                assert time.monotonic() < deadline, "aucun événement SSE"
            assert got is not None and got["kind"] == "alert"
            user_code = got["payload"]["message"]
        # Approbation hors flux : le login doit se terminer avant la sortie.
        fake_state.approve(user_code, approve=True)
        deadline = time.monotonic() + 20.0
        while True:
            body = tc.get("/v1/auth/login", headers=auth).json()
            if body["phase"] in ("completed", "cancelled"):
                break
            assert time.monotonic() < deadline, f"login non terminé : {body}"
    assert core.login_status().phase == "completed"


# -- authentification ---------------------------------------------------------------


async def _login(api: httpx.AsyncClient, state: FakeBackendState) -> None:
    resp = await api.post("/v1/auth/login")
    assert resp.status_code == 200
    deadline = asyncio.get_running_loop().time() + 15.0
    user_code: str | None = None
    while True:
        body = (await api.get("/v1/auth/login")).json()
        if body["user_code"]:
            user_code = body["user_code"]
            break
        assert body["phase"] in ("idle", "awaiting_approval"), body
        assert asyncio.get_running_loop().time() < deadline, "code non reçu"
        # Poll agressif (sleep(0) : une simple itération de boucle) : le core
        # consomme son budget simulé en ~60 ms réel — une veille artificielle
        # (50 ms) laissait l'autorisation expirer avant qu'on l'approuve.
        await asyncio.sleep(0)
    state.approve(user_code or "", approve=True)
    while True:
        body = (await api.get("/v1/auth/login")).json()
        if body["phase"] == "completed":
            return
        assert body["phase"] != "failed", body
        assert asyncio.get_running_loop().time() < deadline, "approbation non vue"
        await asyncio.sleep(0.05)


async def test_auth_login_logout_whoami(
    api: httpx.AsyncClient, fake_state: FakeBackendState
) -> None:
    await _login(api, fake_state)
    body = (await api.get("/v1/auth/whoami")).json()
    assert body["logged_in"] is True
    assert body["profile"]["email"] == "user@example.com"
    body = (await api.post("/v1/auth/logout")).json()
    assert body == {"logged_in": False}
    assert (await api.get("/v1/auth/whoami")).json() == {"logged_in": False}


# -- capteurs --------------------------------------------------------------------------


async def test_sensors_scan_connect_disconnect(api: httpx.AsyncClient) -> None:
    body = (await api.post("/v1/sensors/scan")).json()
    assert [s["identifier"] for s in body["sensors"]] == ["synthetic-001"]

    body = (await api.post("/v1/sensors/synthetic-001/connect")).json()
    # Le relay enregistre le capteur côté backend à la connexion (best-effort).
    assert body["identifier"] == "synthetic-001"
    assert body["connected"] is True
    assert body["device_registered"] is True
    assert body["device_id"]
    assert body["registration_error"] is None

    body = (await api.get("/v1/sensors")).json()
    sensor = body["sensors"][0]
    assert sensor["connected"] is True
    assert sensor["channels"], "info du capteur attendue après connexion"

    resp = await api.post("/v1/sensors/synthetic-001/disconnect")
    assert resp.status_code == 200
    body = (await api.get("/v1/sensors")).json()
    assert body["sensors"] == []

    # Identifiant inconnu → erreur de contrôle (404).
    resp = await api.post("/v1/sensors/inexistant/connect")
    assert resp.status_code == 404


# -- catalogue & séance -------------------------------------------------------------------


async def test_catalog_via_api(api: httpx.AsyncClient) -> None:
    # Le catalogue du faux backend est public ; l'API locale restitue la liste.
    body = (await api.get("/v1/athletes")).json()
    assert isinstance(body["athletes"], list)
    body = (await api.get("/v1/setups")).json()
    assert isinstance(body["setups"], list)


async def test_session_lifecycle(
    api: httpx.AsyncClient, fake_state: FakeBackendState, backend: httpx.AsyncClient
) -> None:
    await _login(api, fake_state)

    # L'athlète porte l'email de l'utilisateur connecté : le scope d'écriture
    # passe par la règle « propriétaire » (même email).
    resp = await backend.post(
        "/api/v1/athletes/", json={"first_name": "Ana", "email": "user@example.com"}
    )
    assert resp.status_code == 201
    athlete = resp.json()

    body = (await api.post("/v1/session/prepare", json={"athlete_id": athlete["id"]})).json()
    assert body["scope_ok"] is True

    resp = await api.post("/v1/sensors/synthetic-001/connect")
    assert resp.status_code == 200, resp.text

    checks = (await api.post("/v1/session/preflight")).json()["checks"]
    assert all(c["ok"] for c in checks), checks

    body = (await api.post("/v1/session/start", json={"athlete_id": athlete["id"]})).json()
    local_id = body["local_id"]
    assert body["state"] in ("recording", "preparing"), body

    # Deuxième démarrage refusé.
    resp = await api.post("/v1/session/start", json={"athlete_id": athlete["id"]})
    assert resp.status_code == 409

    # Marqueur pendant l'enregistrement.
    resp = await api.post("/v1/markers", json={"kind": "note", "text": "accéléré"})
    assert resp.status_code == 200 and "offset_ms" in resp.json()

    # Attendre que des blocs soient persistés, puis arrêter (vidage inclus).
    deadline = asyncio.get_running_loop().time() + 15.0
    while True:
        outbox = (await api.get("/v1/outbox")).json()
        if outbox["pending_blocks"] > 0 or outbox["acked_blocks"] > 0:
            break
        assert asyncio.get_running_loop().time() < deadline, "aucun bloc produit"
        await asyncio.sleep(0.1)

    body = (await api.post("/v1/session/stop")).json()
    assert body["state"] == "done", body
    assert body["completed"] is True
    outbox = (await api.get("/v1/outbox")).json()
    assert outbox["pending_blocks"] == 0
    assert local_id not in outbox["sessions"]

    # Arrêt sans séance → erreur de contrôle.
    resp = await api.post("/v1/session/stop")
    assert resp.status_code == 409


async def test_outbox_retry(api: httpx.AsyncClient) -> None:
    body = (await api.post("/v1/outbox/retry", json={})).json()
    assert isinstance(body["released"], int)
