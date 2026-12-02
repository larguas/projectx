"""P08 — état de synchronisation backend exposé par le relay.

L'utilisateur voit deux preuves distinctes pour chaque capteur connecté :

- capteur en ligne (bluetooth) : ``connected`` ;
- capteur synchronisé avec la plateforme distante : ``backend_synced``
  (Device enregistré côté backend par numéro de série) + ``device_id``.

Couvre :
- retour de ``/v1/sensors`` et ``/v1/status`` après connexion (succès) ;
- retour après échec d'enregistrement (best-effort) — synchro faux, erreur listée ;
- oubli du registre après déconnexion ;
- capture de l'état de synchro lors du démarrage de séance (succès et échec).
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
from fake_backend.app import FakeBackendState
from fake_backend.app import create_app as create_fake
from fake_backend.clock import FakeClock

TOKEN = "test-control-token"
BASE = "http://fake-backend"


def _login_sleep(fake_clock: FakeClock) -> Callable[[float], Coroutine[Any, Any, None]]:
    async def _sleep(seconds: float) -> None:
        fake_clock.advance(seconds)
        await asyncio.sleep(0)

    return _sleep


@contextlib.asynccontextmanager
async def _make_client(
    adapter: Any, fake_clock: FakeClock, fake_app: FastAPI
) -> AsyncIterator[tuple[httpx.AsyncClient, httpx.AsyncClient]]:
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


async def test_sensors_list_reports_backend_sync_after_connect(
    fake_clock: FakeClock, fake_app: FastAPI
) -> None:
    adapter = SyntheticAdapter(serial_number="SYN-SYNC-1", num_frames=None)
    async with _make_client(adapter, fake_clock, fake_app) as (api, _backend):
        assert (await api.post("/v1/sensors/synthetic-001/connect")).status_code == 200

        body = (await api.get("/v1/sensors")).json()
        assert len(body["sensors"]) == 1
        sensor = body["sensors"][0]
        # En ligne (bluetooth) et synchronisé (backend) — deux preuves distinctes.
        assert sensor["connected"] is True
        assert sensor["backend_synced"] is True
        assert sensor["device_id"]
        assert sensor["backend_sync_error"] is None

        # /v1/status restitue la même image (consommé par la bannière/UI).
        status = (await api.get("/v1/status")).json()
        assert status["sensors"][0]["backend_synced"] is True
        assert status["sensors"][0]["device_id"] == sensor["device_id"]


async def test_sensors_list_reports_failed_sync_and_error(
    fake_clock: FakeClock, fake_app: FastAPI
) -> None:
    # Best-effort : sans numéro de série, le capteur reste connecté mais le
    # backend ne peut pas enregistrer le Device — synchro fausse + erreur.
    adapter = SyntheticAdapter(serial_number=None, num_frames=None)
    async with _make_client(adapter, fake_clock, fake_app) as (api, _backend):
        resp = await api.post("/v1/sensors/synthetic-001/connect")
        assert resp.status_code == 200, resp.text

        body = (await api.get("/v1/sensors")).json()
        sensor = body["sensors"][0]
        assert sensor["connected"] is True
        assert sensor["backend_synced"] is False
        assert sensor["device_id"] is None
        assert sensor["backend_sync_error"]
        assert "numéro de série" in sensor["backend_sync_error"]


async def test_disconnect_forgets_backend_sync(fake_clock: FakeClock, fake_app: FastAPI) -> None:
    adapter = SyntheticAdapter(serial_number="SYN-SYNC-2", num_frames=None)
    async with _make_client(adapter, fake_clock, fake_app) as (api, _backend):
        assert (await api.post("/v1/sensors/synthetic-001/connect")).status_code == 200
        assert (await api.get("/v1/sensors")).json()["sensors"][0]["backend_synced"] is True

        assert (await api.post("/v1/sensors/synthetic-001/disconnect")).status_code == 200
        assert (await api.get("/v1/sensors")).json()["sensors"] == []


async def test_session_start_refreshes_sync_state_and_keeps_failure(
    fake_clock: FakeClock, fake_app: FastAPI
) -> None:
    # Échec du lien backend à la séance (pas de modèle dans le catalogue) :
    # l'erreur propagée est consignée sur le capteur (l'écran Capteurs relaye).
    adapter = SyntheticAdapter(model_code="nonexistent_sensor_xyz", num_frames=None)
    async with _make_client(adapter, fake_clock, fake_app) as (api, backend):
        athlete = await _athlete(backend)
        assert (await api.post("/v1/sensors/synthetic-001/connect")).status_code == 200

        resp = await api.post("/v1/session/start", json={"athlete_id": athlete["id"]})
        assert resp.status_code == 422, resp.text

        sensor = (await api.get("/v1/sensors")).json()["sensors"][0]
        assert sensor["connected"] is True
        assert sensor["backend_synced"] is False
        assert sensor["backend_sync_error"]
        assert "nonexistent_sensor_xyz" in sensor["backend_sync_error"]


async def test_session_start_success_reports_synced_sensor(
    fake_clock: FakeClock, fake_app: FastAPI
) -> None:
    adapter = SyntheticAdapter(serial_number="SYN-SYNC-3", num_frames=None)
    async with _make_client(adapter, fake_clock, fake_app) as (api, backend):
        athlete = await _athlete(backend)
        assert (await api.post("/v1/sensors/synthetic-001/connect")).status_code == 200
        resp = await api.post("/v1/session/start", json={"athlete_id": athlete["id"]})
        assert resp.status_code == 200, resp.text

        sensor = (await api.get("/v1/sensors")).json()["sensors"][0]
        assert sensor["connected"] is True
        assert sensor["backend_synced"] is True
        assert sensor["device_id"]
        assert sensor["backend_sync_error"] is None
