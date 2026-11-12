"""P09 — CLI : commandes pilotant le daemon local (CliRunner).

Le daemon tourne dans un thread dédié (sa propre boucle asyncio) pour que les
commandes — qui font ``asyncio.run`` — s'exécutent sur le thread principal,
sans boucle active. Le cœur est branché sur le faux backend in-process ; la
connexion se fait par httpx avant les commandes de séance.
"""

from __future__ import annotations

import asyncio
import threading
import time
from collections.abc import Callable, Coroutine, Iterator
from typing import Any

import httpx
import pytest
from fastapi import FastAPI
from starlette.testclient import TestClient
from typer.testing import CliRunner

from emg_agent import cli as cli_module
from emg_agent.adapters.synthetic import SyntheticAdapter
from emg_agent.authentication.token_store import TokenStore
from emg_agent.config import load_config
from emg_agent.control import runtime, security
from emg_agent.control.core import AgentCore
from emg_agent.control.daemon import run_daemon
from fake_backend.app import FakeBackendState
from fake_backend.app import create_app as create_fake
from fake_backend.clock import FakeClock

BASE = "http://fake-backend"
runner = CliRunner()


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


def _start_daemon(core: AgentCore) -> tuple[threading.Thread, threading.Event, int]:
    """Démarre le daemon dans un thread dédié et attend l'écoute.

    Retourne ``(thread, stop_event, port)``. Le fichier d'exécution est écrit
    au chemin par défaut (dossier de données isolé), comme pour le vrai daemon.
    """
    ready = threading.Event()
    stop_req = threading.Event()
    port_box: list[int] = []

    def run() -> None:
        async def supervise() -> None:
            stop = asyncio.Event()
            task = run_daemon(
                load_config(api_base_url=BASE), core=core, preferred_port=0, stop_event=stop
            )
            deadline = time.monotonic() + 15.0
            while True:
                info = runtime.read_runtime()
                if info is not None:
                    port_box.append(info.port)
                    break
                assert time.monotonic() < deadline, "fichier d'exécution non écrit"
                await asyncio.sleep(0.02)
            ready.set()
            await asyncio.get_running_loop().run_in_executor(None, stop_req.wait)
            stop.set()
            await asyncio.wait_for(task, timeout=60)

        asyncio.run(supervise())

    thread = threading.Thread(target=run, daemon=True)
    thread.start()
    assert ready.wait(20), "daemon non démarré"
    return thread, stop_req, port_box[0]


@pytest.fixture()
def daemon(core: AgentCore) -> Iterator[tuple[threading.Event, int]]:
    thread, stop_req, port = _start_daemon(core)
    try:
        yield stop_req, port
    finally:
        stop_req.set()
        thread.join(timeout=60)


def _api(port: int) -> httpx.Client:
    token = security.load_or_create_token()
    return httpx.Client(
        base_url=f"http://127.0.0.1:{port}",
        headers={"Authorization": f"Bearer {token}"},
        timeout=30,
    )


def _wait_ready(client: httpx.Client, deadline_s: float = 10.0) -> None:
    """uvicorn n'accepte que peu après l'écriture du fichier d'exécution."""
    deadline = time.monotonic() + deadline_s
    while True:
        try:
            client.get("/v1/status")
            return
        except httpx.ConnectError:
            assert time.monotonic() < deadline, "daemon ne répond pas"
            time.sleep(0.05)


def _login(client: httpx.Client, state: FakeBackendState) -> None:
    assert client.post("/v1/auth/login").status_code == 200
    deadline = time.monotonic() + 15.0
    user_code: str | None = None
    while user_code is None:
        body = client.get("/v1/auth/login").json()
        user_code = body["user_code"]
        if user_code is None:
            assert time.monotonic() < deadline, "code non reçu"
            time.sleep(0.02)
    state.approve(user_code, approve=True)
    deadline = time.monotonic() + 15.0
    while True:
        body = client.get("/v1/auth/login").json()
        if body["phase"] == "completed":
            return
        assert body["phase"] != "failed", body
        assert time.monotonic() < deadline, "flux de connexion non terminé"
        time.sleep(0.02)


def test_status_cli_without_daemon_fails() -> None:
    result = runner.invoke(cli_module.app, ["status"])
    assert result.exit_code == 1
    assert "Daemon local non détecté" in result.output


def test_status_cli_shows_daemon_state(daemon: tuple[threading.Event, int]) -> None:
    _stop, port = daemon
    with _api(port) as client:
        _wait_ready(client)

    result = runner.invoke(cli_module.app, ["status"])
    assert result.exit_code == 0, result.output
    assert "statut" in result.output
    assert "Connexion" in result.output


def test_record_start_mark_stop_cli(
    daemon: tuple[threading.Event, int],
    fake_state: FakeBackendState,
    fake_app: Any,
) -> None:
    _stop, port = daemon

    with _api(port) as client:
        _wait_ready(client)
        _login(client, fake_state)

    # Athlète créé directement sur le faux backend (catalogue partagé).
    with TestClient(fake_app, base_url=BASE) as bclient:
        resp = bclient.post(
            "/api/v1/athletes/", json={"first_name": "Léo", "email": "user@example.com"}
        )
    assert resp.status_code == 201, resp.text
    athlete = resp.json()

    with _api(port) as client:
        connect = client.post("/v1/sensors/synthetic-001/connect")
        assert connect.status_code == 200, connect.text

    result = runner.invoke(cli_module.app, ["record", "start", "--athlete", athlete["id"]])
    assert result.exit_code == 0, result.output
    assert "Séance démarrée" in result.output

    with _api(port) as client:
        deadline = time.monotonic() + 30.0
        while True:
            body = client.get("/v1/status").json()
            if body["session"] is not None and body["session"]["state"] == "recording":
                break
            assert time.monotonic() < deadline, f"jamais en recording : {body}"
            time.sleep(0.1)

    result = runner.invoke(cli_module.app, ["mark", "note", "ralentir"])
    assert result.exit_code == 0, result.output
    assert "Marqueur" in result.output

    result = runner.invoke(cli_module.app, ["record", "stop"])
    assert result.exit_code == 0, result.output
    assert "Séance arrêtée" in result.output

    result = runner.invoke(cli_module.app, ["outbox"])
    assert result.exit_code == 0, result.output
    assert "Outbox" in result.output
