"""P08 — placement transparent à la création d'une séance.

Quand aucun placement n'est fourni explicitement (et que la séance n'est pas
une calibration), le relay applique automatiquement le placement proposé par le
backend (« même placement que la dernière fois »). Intention : l'utilisateur
choisit seulement l'athlète — aucune course de placement préalable à faire.

Couvre :
- placement suggéré appliqué automatiquement ;
- pas de placement suggéré : la séance démarre sans placement.
"""

from __future__ import annotations

from typing import Any

import httpx
import pytest
from fastapi import FastAPI

from fake_backend.app import FakeBackendState
from fake_backend.app import create_app as create_fake
from fake_backend.clock import FakeClock
from test_device_registration_p08 import (
    _athlete,
    _make_client,
)


@pytest.fixture()
def fake_app(fake_state: FakeBackendState) -> FastAPI:
    return create_fake(state=fake_state)


async def _create_setup(backend: httpx.AsyncClient, athlete_id: str) -> dict[str, Any]:
    resp = await backend.post(
        "/api/v1/setups/", json={"name": "Placement Ana", "athlete": athlete_id}
    )
    assert resp.status_code == 201, resp.text
    payload: dict[str, Any] = resp.json()
    return payload


async def _create_session_with_setup(
    backend: httpx.AsyncClient, athlete_id: str, setup_id: str
) -> dict[str, Any]:
    resp = await backend.post(
        "/api/v1/sessions/",
        json={"athlete": athlete_id, "session_type": "training", "setup": setup_id},
    )
    assert resp.status_code == 201, resp.text
    payload: dict[str, Any] = resp.json()
    return payload


async def test_session_start_auto_applies_suggested_setup(
    fake_clock: FakeClock, fake_app: FastAPI
) -> None:
    from emg_agent.adapters.synthetic import SyntheticAdapter

    adapter = SyntheticAdapter(serial_number="SYN-SETUP-1")
    async with _make_client(adapter, fake_clock, fake_app) as (api, backend):
        athlete = await _athlete(backend)
        setup = await _create_setup(backend, athlete["id"])
        past = await _create_session_with_setup(backend, athlete["id"], setup["id"])

        assert (await api.post("/v1/sensors/synthetic-001/connect")).status_code == 200
        resp = await api.post("/v1/session/start", json={"athlete_id": athlete["id"]})
        assert resp.status_code == 200, resp.text

        # La nouvelle séance (dernière en insertion) porte le placement suggéré.
        sessions = (await backend.get("/api/v1/sessions/")).json()["results"]
        new = next(s for s in sessions if s["id"] != past["id"])
        assert new["setup"] == setup["id"]


async def test_session_start_without_setup_creates_session_without_setup(
    fake_clock: FakeClock, fake_app: FastAPI
) -> None:
    from emg_agent.adapters.synthetic import SyntheticAdapter

    adapter = SyntheticAdapter(serial_number="SYN-SETUP-2")
    async with _make_client(adapter, fake_clock, fake_app) as (api, backend):
        athlete = await _athlete(backend)

        assert (await api.post("/v1/sensors/synthetic-001/connect")).status_code == 200
        resp = await api.post("/v1/session/start", json={"athlete_id": athlete["id"]})
        assert resp.status_code == 200, resp.text

        sessions = (await backend.get("/api/v1/sessions/")).json()["results"]
        assert sessions[-1]["setup"] is None
