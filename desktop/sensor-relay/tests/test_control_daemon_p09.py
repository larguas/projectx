"""P09 — Daemon : instance unique, fichier d'exécution, arrêt propre.

Le daemon tourne ici comme tâche asyncio dans le même processus (port éphémère,
état dans un dossier tmp) ; le cœur est branché sur le faux backend in-process.
L'API est interrogée par httpx sur le vrai socket 127.0.0.1 — le lifespan du
daemon démarre et arrête le cœur.
"""

from __future__ import annotations

import asyncio
import os
import sqlite3
import time
from collections.abc import AsyncIterator, Callable, Coroutine
from pathlib import Path
from typing import Any

import httpx
import pytest
from fastapi import FastAPI
from filelock import FileLock

from emg_agent import paths
from emg_agent.adapters.synthetic import SyntheticAdapter
from emg_agent.authentication.token_store import TokenStore
from emg_agent.config import load_config
from emg_agent.control import runtime, security
from emg_agent.control.core import AgentCore
from emg_agent.control.daemon import DaemonAlreadyRunning, run_daemon
from fake_backend.app import FakeBackendState
from fake_backend.app import create_app as create_fake
from fake_backend.clock import FakeClock

BASE = "http://fake-backend"


def _login_sleep(fake_clock: FakeClock) -> Callable[[float], Coroutine[Any, Any, None]]:
    """Sleep du flux device code : avance l'horloge simulée (pas d'attente réelle)."""

    async def _sleep(seconds: float) -> None:
        fake_clock.advance(seconds)
        await asyncio.sleep(0)

    return _sleep


@pytest.fixture()
def fake_app(fake_state: FakeBackendState) -> FastAPI:
    """Une seule instance du faux backend (catalogue local à l'instance)."""
    return create_fake(state=fake_state)


@pytest.fixture()
def core(fake_clock: FakeClock, fake_app: FastAPI) -> AgentCore:
    """Cœur non démarré : le lifespan du daemon gère start/shutdown."""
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
def state_dir(tmp_path: Path) -> Path:
    d = tmp_path / "daemon-state"
    d.mkdir()
    return d


@pytest.fixture()
async def daemon(
    core: AgentCore, state_dir: Path
) -> AsyncIterator[tuple[asyncio.Task[int], asyncio.Event]]:
    stop = asyncio.Event()
    task = run_daemon(
        load_config(api_base_url=BASE),
        core=core,
        preferred_port=0,  # port éphémère : aucune collision
        stop_event=stop,
        state_dir=state_dir,
    )
    try:
        yield task, stop
    finally:
        stop.set()
        await asyncio.wait_for(task, timeout=60)


async def _wait_runtime(state_dir: Path, deadline_s: float = 15.0) -> int:
    """Port écouté, lu dans le fichier d'exécution (apparu au démarrage)."""
    deadline = time.monotonic() + deadline_s
    while True:
        info = runtime.read_runtime(state_dir / runtime.RUNTIME_FILE_NAME)
        if info is not None:
            return info.port
        assert time.monotonic() < deadline, "fichier d'exécution non écrit"
        await asyncio.sleep(0.02)


async def _login(client: httpx.AsyncClient, state: FakeBackendState) -> None:
    assert (await client.post("/v1/auth/login")).status_code == 200
    deadline = time.monotonic() + 15.0
    user_code: str | None = None
    while user_code is None:
        body = (await client.get("/v1/auth/login")).json()
        user_code = body["user_code"]
        if user_code is None:
            assert time.monotonic() < deadline, "code non reçu"
            await asyncio.sleep(0.02)
    state.approve(user_code, approve=True)
    deadline = time.monotonic() + 15.0
    while True:
        body = (await client.get("/v1/auth/login")).json()
        if body["phase"] == "completed":
            return
        assert body["phase"] != "failed", body
        assert time.monotonic() < deadline, "flux de connexion non terminé"
        await asyncio.sleep(0.02)


def _auth_client(port: int) -> httpx.AsyncClient:
    token = security.load_or_create_token()
    return httpx.AsyncClient(
        base_url=f"http://127.0.0.1:{port}",
        headers={"Authorization": f"Bearer {token}"},
        timeout=30,
    )


async def _wait_ready(client: httpx.AsyncClient, deadline_s: float = 10.0) -> None:
    """uvicorn n'accepte que peu après l'écriture du fichier d'exécution."""
    deadline = time.monotonic() + deadline_s
    while True:
        try:
            await client.get("/v1/status")
            return
        except httpx.ConnectError:
            assert time.monotonic() < deadline, "daemon ne répond pas"
            await asyncio.sleep(0.05)


async def test_daemon_serves_status_and_writes_runtime(
    daemon: tuple[asyncio.Task[int], asyncio.Event], state_dir: Path
) -> None:
    _task, _stop = daemon
    port = await _wait_runtime(state_dir)

    info = runtime.read_runtime(state_dir / runtime.RUNTIME_FILE_NAME)
    assert info is not None and info.pid == os.getpid()

    async with _auth_client(port) as client:
        await _wait_ready(client)
        resp = await client.get("/v1/status")
        assert resp.status_code == 200, resp.text
        body = resp.json()
        assert body["connection"] in ("online", "offline", "reauth_required")
        assert body["session"] is None

    bad = httpx.AsyncClient(
        base_url=f"http://127.0.0.1:{port}",
        headers={"Authorization": "Bearer mauvais-jeton"},
        timeout=10,
    )
    async with bad as client:
        assert (await client.get("/v1/status")).status_code == 401

    # L'arrêt propre est fait par le fixture (stop_event + attente de la tâche).


async def test_daemon_single_instance(core: AgentCore, state_dir: Path) -> None:
    lock = FileLock(str(state_dir / "daemon.lock"), timeout=5)
    lock.acquire()
    try:
        task = run_daemon(
            load_config(api_base_url=BASE),
            core=core,
            preferred_port=0,
            state_dir=state_dir,
        )
        with pytest.raises(DaemonAlreadyRunning):
            await asyncio.wait_for(task, timeout=15)
    finally:
        lock.release()


async def test_daemon_shutdown_during_recording_keeps_outbox(
    daemon: tuple[asyncio.Task[int], asyncio.Event],
    state_dir: Path,
    fake_state: FakeBackendState,
    fake_app: Any,
) -> None:
    task, stop = daemon
    port = await _wait_runtime(state_dir)

    async with _auth_client(port) as client:
        await _wait_ready(client)
        await _login(client, fake_state)

        # Athlète créé directement sur le faux backend (catalogue partagé).
        async with httpx.AsyncClient(
            transport=httpx.ASGITransport(app=fake_app), base_url=BASE, timeout=10
        ) as bclient:
            resp = await bclient.post(
                "/api/v1/athletes/", json={"first_name": "Léo", "email": "user@example.com"}
            )
        assert resp.status_code == 201, resp.text
        athlete = resp.json()

        connect = await client.post("/v1/sensors/synthetic-001/connect")
        assert connect.status_code == 200, connect.text
        start = await client.post("/v1/session/start", json={"athlete_id": athlete["id"]})
        assert start.status_code == 200, start.text

        # En attente de l'état « recording » (pré-vol qualité ~3 s).
        deadline = time.monotonic() + 30.0
        while True:
            body = (await client.get("/v1/status")).json()
            if body["session"] is not None and body["session"]["state"] == "recording":
                break
            assert time.monotonic() < deadline, f"jamais en recording : {body}"
            await asyncio.sleep(0.1)

        stop.set()  # arrêt brutal pendant l'enregistrement

    rc = await asyncio.wait_for(task, timeout=60)
    assert rc == 0
    assert not (state_dir / runtime.RUNTIME_FILE_NAME).exists()

    # Le verrou est libéré : un autre daemon peut démarrer.
    lock = FileLock(str(state_dir / "daemon.lock"), timeout=2)
    lock.acquire()
    lock.release()

    # Le daemon ne termine jamais la séance : les blocs restent dans l'outbox
    # (aucune purge sans vérification de fin de séance) et l'état local est
    # toujours « recording » (reprise au prochain démarrage).
    db = paths.data_dir() / "agent.db"
    conn = sqlite3.connect(db)
    try:
        n_blocks = int(conn.execute("SELECT COUNT(*) FROM outbox").fetchone()[0])
        states = [str(r[0]) for r in conn.execute("SELECT state FROM local_sessions")]
    finally:
        conn.close()
    assert n_blocks > 0
    assert "recording" in states
