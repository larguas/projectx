"""P09 — endpoints WebSocket (``/v1/events/ws``, ``/v1/live``).

Le ``TestClient`` Starlette est requis : il gère les connexions streaming et
exécute le lifespan de l'application (démarrage/arrêt du cœur), contrairement
au transport ASGI d'httpx. La base URL en loopback est obligatoire (contrôle
``Host``) ; les jetons passent par l'en-tête ``Authorization``.
"""

from __future__ import annotations

import asyncio
import json
import time
from collections.abc import Callable, Coroutine, Iterator
from typing import Any

import httpx
import pytest
from starlette.testclient import TestClient
from starlette.websockets import WebSocketDisconnect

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
AUTH = {"Authorization": f"Bearer {TOKEN}"}
# Le TestClient impose ``Host: testserver`` sur les WebSocket : on le réécrit
# en loopback pour satisfaire le contrôle ``Host`` de l'API.
WS_HOST = {"host": "127.0.0.1"}


def _ws_headers(**extra: str) -> dict[str, str]:
    headers = dict(WS_HOST)
    headers.update(extra)
    return headers


@pytest.fixture()
def fake_app(fake_state: FakeBackendState) -> Any:
    """Une seule instance du faux backend (catalogue local à l'app)."""
    return create_fake(state=fake_state)


def _login_sleep(fake_clock: FakeClock) -> Callable[[float], Coroutine[Any, Any, None]]:
    """Sleep du flux device code : avance l'horloge simulée (pas d'attente réelle)."""

    async def _sleep(seconds: float) -> None:
        fake_clock.advance(seconds)
        await asyncio.sleep(0)

    return _sleep


@pytest.fixture()
def core(fake_clock: FakeClock, fake_app: Any) -> AgentCore:
    settings = load_config(api_base_url=BASE)
    return AgentCore(
        settings,
        adapters=(SyntheticAdapter(num_frames=None),),
        http_transport=httpx.ASGITransport(app=fake_app),
        token_store=TokenStore(BASE, insecure_file_store=True),
        login_sleep=_login_sleep(fake_clock),
        login_now=fake_clock.now,
    )


@pytest.fixture()
def client(core: AgentCore) -> Iterator[TestClient]:
    app = create_app(core, token=TOKEN)
    # Pas d'en-têtes par défaut : ils fuiraient dans les scopes WebSocket.
    with TestClient(app, base_url="http://127.0.0.1") as test_client:
        yield test_client


@pytest.fixture()
def backend(fake_app: Any) -> Iterator[TestClient]:
    """Client HTTP synchrone sur le faux backend (catalogue, athlètes)."""
    with TestClient(fake_app, base_url=BASE) as test_client:
        yield test_client


# -- /v1/events/ws -----------------------------------------------------------


def _expect_close(client: TestClient, url: str, **kwargs: Any) -> int:
    with (
        pytest.raises(WebSocketDisconnect) as excinfo,
        client.websocket_connect(url, **kwargs) as ws,
    ):
        ws.receive_text()
    return excinfo.value.code or 1005


def test_events_ws_rejects_missing_and_bad_token(client: TestClient) -> None:
    assert _expect_close(client, "/v1/events/ws", headers=_ws_headers()) == 4401
    bad = _ws_headers(Authorization="Bearer autre-jeton")
    assert _expect_close(client, "/v1/events/ws", headers=bad) == 4401


def test_events_ws_rejects_foreign_origin(client: TestClient) -> None:
    headers = _ws_headers(**AUTH, origin="http://evil.example")
    assert _expect_close(client, "/v1/events/ws", headers=headers) == 4403


def test_events_ws_delivers_bus_events(client: TestClient, fake_state: FakeBackendState) -> None:
    with client.websocket_connect("/v1/events/ws", headers=_ws_headers(**AUTH)) as ws:
        # Le démarrage du flux device code publie une alerte sur le bus.
        resp = client.post("/v1/auth/login", headers=AUTH)
        assert resp.status_code == 200, resp.text
        deadline = time.monotonic() + 10.0
        while time.monotonic() < deadline:
            message = json.loads(ws.receive_text())
            if message["payload"].get("code") == "device_code":
                break
        assert message["kind"] == "alert"
        assert message["payload"]["message"]
    # L'approbation évite un échec de flux au teardown du cœur.
    body = client.get("/v1/auth/login", headers=AUTH).json()
    if body.get("user_code") and body["phase"] == "awaiting_approval":
        fake_state.approve(body["user_code"], approve=True)


# -- /v1/live -----------------------------------------------------------------


def test_live_ws_closes_without_session(client: TestClient) -> None:
    # Refus avant accept (code 4404) : l'exception est levée à la connexion.
    with (
        pytest.raises(WebSocketDisconnect) as excinfo,
        client.websocket_connect("/v1/live", headers=_ws_headers(**AUTH)),
    ):
        pass
    assert excinfo.value.code == 4404


def _login(client: TestClient, state: FakeBackendState) -> None:
    assert client.post("/v1/auth/login", headers=AUTH).status_code == 200
    deadline = time.monotonic() + 15.0
    user_code: str | None = None
    while True:
        body = client.get("/v1/auth/login", headers=AUTH).json()
        if body["user_code"]:
            user_code = body["user_code"]
            break
        assert time.monotonic() < deadline, "code non reçu"
        time.sleep(0.02)
    state.approve(user_code or "", approve=True)
    while True:
        body = client.get("/v1/auth/login", headers=AUTH).json()
        if body["phase"] == "completed":
            return
        assert body["phase"] != "failed", body
        assert time.monotonic() < deadline, "approbation non vue"
        time.sleep(0.02)


def test_live_ws_streams_decimated_frames(
    client: TestClient, fake_state: FakeBackendState, backend: TestClient
) -> None:
    _login(client, fake_state)
    resp = backend.post(
        "/api/v1/athletes/", json={"first_name": "Ana", "email": "user@example.com"}
    )
    assert resp.status_code == 201, resp.text
    athlete = resp.json()

    connect = client.post("/v1/sensors/synthetic-001/connect", headers=AUTH)
    assert connect.status_code == 200, connect.text
    body = client.post("/v1/session/start", json={"athlete_id": athlete["id"]}, headers=AUTH).json()
    assert body["state"] in ("recording", "preparing"), body

    with client.websocket_connect("/v1/live", headers=_ws_headers(**AUTH)) as ws:
        chunks = [json.loads(ws.receive_text()) for _ in range(2)]
    for chunk in chunks:
        assert isinstance(chunk["device_counter"], int)
        assert any(len(v) > 0 for v in chunk["values"].values())

    stop = client.post("/v1/session/stop", headers=AUTH)
    assert stop.status_code == 200, stop.text


def test_live_ws_closes_when_session_stops(
    client: TestClient, fake_state: FakeBackendState, backend: TestClient
) -> None:
    _login(client, fake_state)
    resp = backend.post(
        "/api/v1/athletes/", json={"first_name": "Léo", "email": "user@example.com"}
    )
    assert resp.status_code == 201, resp.text
    athlete = resp.json()

    connect = client.post("/v1/sensors/synthetic-001/connect", headers=AUTH)
    assert connect.status_code == 200, connect.text
    body = client.post("/v1/session/start", json={"athlete_id": athlete["id"]}, headers=AUTH).json()
    assert body["state"] in ("recording", "preparing"), body

    with client.websocket_connect("/v1/live", headers=_ws_headers(**AUTH)) as ws:
        json.loads(ws.receive_text())  # le flux est vivant
        stop = client.post("/v1/session/stop", headers=AUTH)
        assert stop.status_code == 200, stop.text
        # Trames déjà tamponnées avant la fermeture : on draine jusqu'au close.
        deadline = time.monotonic() + 10.0
        code = 1005
        while True:
            try:
                ws.receive_text()
            except WebSocketDisconnect as exc:
                code = exc.code or 1005
                break
            assert time.monotonic() < deadline, "flux live non terminé"
    assert code in (1000, 1005)
