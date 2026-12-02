"""P08 — enregistrement fidèle du capteur côté backend (layer controle).

Le capteur connecté est rattaché à un ``Device`` du backend par numéro de
série (création si absent). Quand le rattachement n'est pas fidèle possible,
le contrôle échoue avec un message clair et actionnable — jamais en poster
une charge invalide au backend (qui répond 400).

Couvre :
- résolution du modèle du catalogue (exact / normalisée / absente) ;
- échec explicite : pas de numéro de série, modèle absent du catalogue ;
- parcours nominal à travers le nouveau chemin (via l'API).
"""

from __future__ import annotations

import asyncio
import contextlib
from collections.abc import AsyncIterator, Callable, Coroutine
from typing import Any

import httpx
import pytest
from fastapi import FastAPI

from emg_agent.adapters.synthetic import SyntheticAdapter
from emg_agent.authentication.token_store import TokenStore
from emg_agent.config import load_config
from emg_agent.control.api import create_app
from emg_agent.control.core import AgentCore
from emg_agent.sessions import preparation as prep
from emg_agent.transport.client import BackendClient
from fake_backend.app import FakeBackendState
from fake_backend.app import create_app as create_fake
from fake_backend.clock import FakeClock

TOKEN = "test-control-token"
BASE = "http://fake-backend"
BASE_API = f"{BASE}/api/v1"


def _login_sleep(fake_clock: FakeClock) -> Callable[[float], Coroutine[Any, Any, None]]:
    """Sleep du flux device code : avance l'horloge simulée (pas d'attente réelle)."""

    async def _sleep(seconds: float) -> None:
        fake_clock.advance(seconds)
        await asyncio.sleep(0)

    return _sleep


@contextlib.asynccontextmanager
async def _typed_client(fake_app: FastAPI) -> AsyncIterator[BackendClient]:
    """Client typé attaché au faux backend (catalogue public, sans authentification)."""
    transport = httpx.ASGITransport(app=fake_app)
    client = httpx.AsyncClient(transport=transport, base_url=BASE_API)
    try:
        yield BackendClient(BASE_API, client=client)
    finally:
        await client.aclose()


@contextlib.asynccontextmanager
async def _make_client(
    adapter: Any, fake_clock: FakeClock, fake_app: FastAPI
) -> AsyncIterator[tuple[httpx.AsyncClient, httpx.AsyncClient]]:
    """Cœur branché sur le faux backend + clients ASGI (API locale + backend)."""
    settings = load_config(api_base_url=BASE)
    core = AgentCore(
        settings,
        adapters=(adapter,),
        http_transport=httpx.ASGITransport(app=fake_app),
        token_store=TokenStore(BASE, insecure_file_store=True),
        login_sleep=_login_sleep(fake_clock),
        login_now=fake_clock.now,
    )
    await core.start()
    try:
        app = create_app(core, token=TOKEN)
        async with (
            httpx.AsyncClient(
                transport=httpx.ASGITransport(app=app),
                base_url="http://127.0.0.1",
                headers={"Authorization": f"Bearer {TOKEN}"},
                timeout=15.0,
            ) as client,
            httpx.AsyncClient(
                transport=httpx.ASGITransport(app=fake_app), base_url=BASE, timeout=10.0
            ) as backend,
        ):
            yield client, backend
    finally:
        await core.shutdown()


@pytest.fixture()
def fake_app(fake_state: FakeBackendState) -> FastAPI:
    return create_fake(state=fake_state)


async def _athlete(backend: httpx.AsyncClient) -> dict[str, Any]:
    resp = await backend.post(
        "/api/v1/athletes/", json={"first_name": "Ana", "email": "user@example.com"}
    )
    assert resp.status_code == 201, resp.text
    return dict(resp.json())


# -- résolution du modèle (helper public) ------------------------------------------


async def test_resolve_device_model_exact_by_name_and_id(fake_app: FastAPI) -> None:
    async with _typed_client(fake_app) as api:
        by_name = await prep.resolve_device_model(api, "synthetic")
        by_id = await prep.resolve_device_model(api, "dm-synthetic")
        assert by_name is not None and by_name.name == "synthetic"
        assert by_id is not None and by_id.name == "synthetic"


async def test_resolve_device_model_normalized_match(fake_app: FastAPI) -> None:
    # Le code de profil « myoware_2_0 » matche le nom du catalogue « Myoware 2.0 »
    # (casse et séparateurs ignorés) — le pont que les DIS lisibles devraient trouver.
    async with _typed_client(fake_app) as api:
        matched = await prep.resolve_device_model(api, "myoware_2_0")
        assert matched is not None
        assert matched.id == "dm-myoware-2-0"


async def test_resolve_device_model_absent(fake_app: FastAPI) -> None:
    async with _typed_client(fake_app) as api:
        assert await prep.resolve_device_model(api, "nonexistent_sensor_xyz") is None
        assert await prep.resolve_device_model(api, "") is None


# -- voie API : échec explicite quand le rattachement n'est pas fidèle --------------


async def test_session_start_refuses_sensor_without_serial(
    fake_clock: FakeClock, fake_app: FastAPI
) -> None:
    adapter = SyntheticAdapter(serial_number=None)
    async with _make_client(adapter, fake_clock, fake_app) as (api, backend):
        athlete = await _athlete(backend)
        assert (await api.post("/v1/sensors/synthetic-001/connect")).status_code == 200
        resp = await api.post("/v1/session/start", json={"athlete_id": athlete["id"]})
        assert resp.status_code == 422, resp.text
        assert "numéro de série" in resp.json()["detail"]


async def test_session_start_refuses_sensor_without_model_match(
    fake_clock: FakeClock, fake_app: FastAPI
) -> None:
    adapter = SyntheticAdapter(model_code="nonexistent_sensor_xyz")
    async with _make_client(adapter, fake_clock, fake_app) as (api, backend):
        athlete = await _athlete(backend)
        assert (await api.post("/v1/sensors/synthetic-001/connect")).status_code == 200
        resp = await api.post("/v1/session/start", json={"athlete_id": athlete["id"]})
        assert resp.status_code == 422, resp.text
        detail = resp.json()["detail"]
        assert "nonexistent_sensor_xyz" in detail
        assert "catalogue" in detail


async def test_session_start_registers_sensor_end_to_end(
    fake_clock: FakeClock, fake_app: FastAPI
) -> None:
    """Parcours nominal : le Device est créé côté backend (modèle + série)."""
    adapter = SyntheticAdapter(serial_number="SYN-REG-1")
    async with _make_client(adapter, fake_clock, fake_app) as (api, backend):
        athlete = await _athlete(backend)
        assert (await api.post("/v1/sensors/synthetic-001/connect")).status_code == 200
        resp = await api.post("/v1/session/start", json={"athlete_id": athlete["id"]})
        assert resp.status_code == 200, resp.text
        devices = (await backend.get("/api/v1/devices/")).json()
        assert devices["count"] == 1
        device = devices["results"][0]
        assert device["serial_number"] == "SYN-REG-1"
        assert device["device_model"]["id"] == "dm-synthetic"


# -- enregistrement au moment de la connexion (le relay enregistre) -----------------


async def test_connect_registers_sensor_immediately(
    fake_clock: FakeClock, fake_app: FastAPI
) -> None:
    """Le capteur est rattaché côté backend dès qu'il est connecté.

    Le relay est l'unique auteur d'écriture de capteurs : la connexion déclenche
    l'enregistrement (par numéro de série) pour que le capteur apparaisse
    côté frontend dès détecté — sans attendre un démarrage de séance.
    """
    adapter = SyntheticAdapter(serial_number="SYN-CONNECT-1")
    async with _make_client(adapter, fake_clock, fake_app) as (api, backend):
        resp = await api.post("/v1/sensors/synthetic-001/connect")
        assert resp.status_code == 200, resp.text
        body = resp.json()
        assert body["connected"] is True
        assert body["device_registered"] is True
        assert body["device_id"]
        assert body["registration_error"] is None

        devices = (await backend.get("/api/v1/devices/")).json()
        assert devices["count"] == 1
        device = devices["results"][0]
        assert device["serial_number"] == "SYN-CONNECT-1"
        assert device["device_model"]["id"] == "dm-synthetic"


async def test_connect_twice_reports_registration_status(
    fake_clock: FakeClock, fake_app: FastAPI
) -> None:
    """Reconnexion du même capteur : l'état d'enregistrement est rapporté.

    La réponse doit toujours porter les champs d'enregistrement — même si la
    connexion existait déjà (la connexion n'a pas besoin d'être « refaite »).
    """
    adapter = SyntheticAdapter(serial_number="SYN-CONNECT-2")
    async with _make_client(adapter, fake_clock, fake_app) as (api, backend):
        first = (await api.post("/v1/sensors/synthetic-001/connect")).json()
        assert first["device_registered"] is True
        second = (await api.post("/v1/sensors/synthetic-001/connect")).json()
        assert second["connected"] is True
        assert second["device_registered"] is True
        assert second["device_id"] == first["device_id"]

        devices = (await backend.get("/api/v1/devices/")).json()
        assert devices["count"] == 1


async def test_connect_without_serial_reports_registration_failure(
    fake_clock: FakeClock, fake_app: FastAPI
) -> None:
    """Pas de série lisible : la connexion est valide, l'enregistrement refusé.

    Le message est actionnable (dans la réponse), aucune série n'est inventée,
    et aucun Device n'est créé côté backend.
    """
    adapter = SyntheticAdapter(serial_number=None)
    async with _make_client(adapter, fake_clock, fake_app) as (api, backend):
        resp = await api.post("/v1/sensors/synthetic-001/connect")
        assert resp.status_code == 200, resp.text
        body = resp.json()
        assert body["connected"] is True
        assert body["device_registered"] is False
        assert body["device_id"] is None
        assert "numéro de série" in body["registration_error"]

        devices = (await backend.get("/api/v1/devices/")).json()
        assert devices["count"] == 0


async def test_connect_with_model_absent_reports_registration_failure(
    fake_clock: FakeClock, fake_app: FastAPI
) -> None:
    """Modèle hors catalogue : la connexion est valide, l'enregistrement refusé."""
    adapter = SyntheticAdapter(model_code="nonexistent_sensor_xyz")
    async with _make_client(adapter, fake_clock, fake_app) as (api, backend):
        resp = await api.post("/v1/sensors/synthetic-001/connect")
        assert resp.status_code == 200, resp.text
        body = resp.json()
        assert body["connected"] is True
        assert body["device_registered"] is False
        assert "nonexistent_sensor_xyz" in body["registration_error"]
        assert "catalogue" in body["registration_error"]

        devices = (await backend.get("/api/v1/devices/")).json()
        assert devices["count"] == 0


async def test_connect_backend_down_stays_connected(
    fake_clock: FakeClock, fake_app: FastAPI
) -> None:
    """Backend indisponible : la connexion reste valide, l'enregistrement échoue.

    La connexion capteur n'a jamais dépendu d'un backend joignable ; l'échec
    d'enregistrement est rapporté dans la réponse, sans bloquer le capteur.
    """
    # Pas de transport ASGI : le backend est injoignable (nom non résoluble).
    settings = load_config(api_base_url=BASE)
    adapter = SyntheticAdapter(serial_number="SYN-OFFLINE-1")
    core = AgentCore(
        settings,
        adapters=(adapter,),
        token_store=TokenStore(BASE, insecure_file_store=True),
        login_sleep=_login_sleep(fake_clock),
        login_now=fake_clock.now,
    )
    await core.start()
    try:
        app = create_app(core, token=TOKEN)
        async with httpx.AsyncClient(
            transport=httpx.ASGITransport(app=app),
            base_url="http://127.0.0.1",
            headers={"Authorization": f"Bearer {TOKEN}"},
            timeout=15.0,
        ) as client:
            resp = await client.post("/v1/sensors/synthetic-001/connect")
            assert resp.status_code == 200, resp.text
            body = resp.json()
            assert body["connected"] is True
            assert body["device_registered"] is False
            assert body["device_id"] is None
            assert body["registration_error"]
    finally:
        await core.shutdown()
