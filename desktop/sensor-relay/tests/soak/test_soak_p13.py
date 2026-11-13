"""P13 — Soak : 1 h d'acquisition simulée (accélérée) avec pannes aléatoires.

Scénarios (doc P13 « Robustesse ») :
- 1 h de flux EMG (8 ch @ 1 kHz, trames de 50 échantillons), générée à 1,25x
  temps réel (25 trames/s) — sous la consommation effective mesurée de la pile
  complète (~27 trames/s en saturation ; la sonde sans envoi donnait 50), tout
  est traité sans overflow ;
- panne réseau totale déterministe (``fault_5xx_rate=1.0``) en pleine séance 1 :
  chaque envoi échoue, l'outbox absorbe, rien n'est perdu ;
- déconnexions capteur périodiques avec reconnexion automatique (le compteur
  matériel est conservé, comme un vrai capteur) ;
- « kill -9 » pendant une seconde séance : annulation brutale des tâches sans
  arrêt propre, puis redémarrage, récupération et complétion.

Vérifications : aucun doublon de séquence, aucun trou non déclaré côté
serveur, outbox vide à la fin, statistiques serveur cohérentes avec l'agent.
"""

from __future__ import annotations

import asyncio
import time
from collections.abc import AsyncIterator, Callable, Coroutine
from pathlib import Path
from typing import Any

import httpx
import pytest
from fastapi import FastAPI

from emg_agent.adapters.base import AdapterDisconnected
from emg_agent.adapters.synthetic import SyntheticAdapter
from emg_agent.adapters.types import SampleFrame, SensorDescriptor, SensorInfo
from emg_agent.authentication.token_store import TokenStore
from emg_agent.config import load_config
from emg_agent.control import runtime, security
from emg_agent.control.api import create_app
from emg_agent.control.core import AgentCore
from emg_agent.control.daemon import run_daemon
from emg_agent.sessions.controller import SessionState
from fake_backend.app import FakeBackendState
from fake_backend.app import create_app as create_fake
from fake_backend.clock import FakeClock

pytestmark = pytest.mark.soak

TOKEN = "soak-token"
BASE = "http://fake-backend"

EMG_CHANNELS = 8
SAMPLE_RATE = 1000.0
FRAME_SIZE = 50
BUDGET_FRAMES = int(3600 * SAMPLE_RATE / FRAME_SIZE)  # 72 000 trames = 1 h
DROP_PROBABILITY = 0.002
DISCONNECT_EVERY = BUDGET_FRAMES // 4
S2_FRAMES = BUDGET_FRAMES // 8  # ~9 000 trames : séance 2 (scénario « kill -9 »)

# Génération à 1,25x temps réel (25 trames/s) : sous la consommation effective
# de la pile complète mesurée en saturation (~27 trames/s sur le poste dev —
# la sonde « sans envoi » donnait 50, mais l'envoi + faux backend in-process
# comptent). Marge ~35 % pour que la file du collecteur ne déborde jamais.
SPEEDUP = 1.25
PER_FRAME_S = FRAME_SIZE / SAMPLE_RATE / SPEEDUP


class FlakySyntheticAdapter(SyntheticAdapter):
    """Capteur simulé : budget global, déconnexions périodiques, compteur
    matériel conservé aux reconnections (pas de remise à zéro)."""

    def __init__(self, *, total_frames: int | None) -> None:
        super().__init__(
            emg_channels=EMG_CHANNELS,
            sample_rate=SAMPLE_RATE,
            frame_size=FRAME_SIZE,
            num_frames=None,
            drop_probability=DROP_PROBABILITY,
            seed=13,
        )
        self._total_budget = total_frames
        self._total_produced = 0

    async def connect(self, descriptor: SensorDescriptor) -> SensorInfo:
        counter, emitted = self._counter, self._emitted
        info = await super().connect(descriptor)
        self._counter, self._emitted = counter, emitted
        return info

    async def stream(self) -> AsyncIterator[SampleFrame]:
        since_disconnect = 0
        async for frame in super().stream():
            self._total_produced += 1
            yield frame
            await asyncio.sleep(PER_FRAME_S)
            if self._total_budget is not None and self._total_produced >= self._total_budget:
                return
            since_disconnect += 1
            if since_disconnect >= DISCONNECT_EVERY:
                raise AdapterDisconnected("Déconnexion simulée (soak)")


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
async def backend(fake_app: FastAPI) -> AsyncIterator[httpx.AsyncClient]:
    """Client direct sur le faux backend (admin, ingestion, athlètes)."""
    transport = httpx.ASGITransport(app=fake_app)
    async with httpx.AsyncClient(transport=transport, base_url=BASE, timeout=30.0) as client:
        yield client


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


def _build_core(
    fake_clock: FakeClock,
    fake_app: FastAPI,
    outbox_path: Path,
    adapter: SyntheticAdapter,
) -> AgentCore:
    """Cœur branché sur le faux backend in-process ; outbox partagée (crash)."""
    core = AgentCore(
        load_config(api_base_url=BASE),
        adapters=(adapter,),
        http_transport=httpx.ASGITransport(app=fake_app),
        token_store=TokenStore(BASE, insecure_file_store=True),
        login_sleep=_login_sleep(fake_clock),
        login_now=fake_clock.now,
        outbox_path=outbox_path,
    )
    # Soak accélérée : l'envoi doit suivre la génération (défaut 2 s trop lent).
    core.uploader._poll_interval = 0.1
    return core


def _auth_client(port: int) -> httpx.AsyncClient:
    token = security.load_or_create_token()
    return httpx.AsyncClient(
        base_url=f"http://127.0.0.1:{port}",
        headers={"Authorization": f"Bearer {token}"},
        timeout=60.0,
    )


def _local_api(core: AgentCore) -> httpx.AsyncClient:
    """API locale in-process (ASGITransport) — séances 2/3 sans daemon."""
    app = create_app(core, token=TOKEN)
    return httpx.AsyncClient(
        transport=httpx.ASGITransport(app=app),
        base_url="http://127.0.0.1",
        headers={"Authorization": f"Bearer {TOKEN}"},
        timeout=120.0,
    )


async def _wait_runtime(state_dir: Path, deadline_s: float = 15.0) -> int:
    """Port écouté, lu dans le fichier d'exécution (apparu au démarrage)."""
    deadline = time.monotonic() + deadline_s
    while True:
        info = runtime.read_runtime(state_dir / runtime.RUNTIME_FILE_NAME)
        if info is not None:
            return info.port
        assert time.monotonic() < deadline, "fichier d'exécution non écrit"
        await asyncio.sleep(0.02)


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


async def _start_session(api: httpx.AsyncClient, athlete_id: str) -> None:
    body = (await api.post("/v1/session/prepare", json={"athlete_id": athlete_id})).json()
    assert body["scope_ok"] is True, body
    resp = await api.post("/v1/sensors/synthetic-001/connect")
    assert resp.status_code == 200, resp.text
    checks = (await api.post("/v1/session/preflight")).json()["checks"]
    assert all(c["ok"] for c in checks), checks
    body = (await api.post("/v1/session/start", json={"athlete_id": athlete_id})).json()
    assert body["state"] in ("recording", "preparing"), body


def _frames(body: dict[str, object]) -> int:
    quality = body.get("quality")
    return int(quality.get("frames_received", 0)) if isinstance(quality, dict) else 0


def _session_state(body: dict[str, object]) -> str | None:
    session = body.get("session")
    if not isinstance(session, dict):
        return None
    state = session.get("state")
    return state if isinstance(state, str) else None


def _outbox_pending(body: dict[str, object]) -> int:
    outbox = body.get("outbox")
    pending = outbox.get("pending_blocks") if isinstance(outbox, dict) else None
    return pending if isinstance(pending, int) else -1


async def _wait_status(
    api: httpx.AsyncClient,
    predicate: Callable[[dict[str, object]], bool],
    what: str,
    deadline_s: float = 300.0,
) -> dict[str, object]:
    deadline = time.monotonic() + deadline_s
    while True:
        body: dict[str, object] = (await api.get("/v1/status")).json()
        if predicate(body):
            return body
        assert time.monotonic() < deadline, (
            f"condition non atteinte : {what} ; dernier statut : "
            f"frames={_frames(body)} state={_session_state(body)} "
            f"outbox={_outbox_pending(body)}"
        )
        await asyncio.sleep(0.25)


async def _kill_process() -> None:
    """« kill -9 » : toutes les tâches du « processus » meurent sans arrêt propre."""
    current = asyncio.current_task()
    victims = [t for t in asyncio.all_tasks() if t is not current and not t.done()]
    for task in victims:
        task.cancel()
    await asyncio.gather(*victims, return_exceptions=True)


async def test_soak_p13(
    fake_clock: FakeClock,
    fake_state: FakeBackendState,
    fake_app: FastAPI,
    backend: httpx.AsyncClient,
    tmp_path: Path,
) -> None:
    state_dir = tmp_path / "daemon-state"
    state_dir.mkdir()
    outbox_path = tmp_path / "agent.db"

    # -- Séance 1 : 1 h accélérée, daemon complet (socket réel) ---------------
    core1 = _build_core(
        fake_clock, fake_app, outbox_path, FlakySyntheticAdapter(total_frames=BUDGET_FRAMES)
    )
    stop1 = asyncio.Event()
    daemon_task = run_daemon(
        load_config(api_base_url=BASE),
        core=core1,
        preferred_port=0,
        stop_event=stop1,
        state_dir=state_dir,
    )
    port = await _wait_runtime(state_dir)
    api1 = _auth_client(port)
    try:
        await _wait_ready(api1)
        await _login(api1, fake_state)

        resp = await backend.post(
            "/api/v1/athletes/", json={"first_name": "Ana", "email": "user@example.com"}
        )
        assert resp.status_code == 201, resp.text
        athlete_id = resp.json()["id"]

        await _start_session(api1, athlete_id)

        # Panne réseau totale pendant quelques secondes en pleine séance :
        # chaque envoi échoue, l'outbox absorbe, rien n'est perdu.
        await _wait_status(
            api1,
            lambda b: _frames(b) >= BUDGET_FRAMES // 2,
            "mi-séance 1",
            deadline_s=1800.0,
        )
        resp = await backend.post("/admin/config/", json={"fault_5xx_rate": 1.0})
        assert resp.status_code == 200
        await asyncio.sleep(3.0)
        resp = await backend.post("/admin/config/", json={"fault_5xx_rate": 0.0})
        assert resp.status_code == 200

        # Flux épuisé : le capteur simulé s'est déconnecté proprement (pas de
        # reconnexion possible). Après la grâce, la séance est en
        # ``needs_attention`` ; on l'arrête normalement, comme le ferait
        # l'utilisateur.
        body_na = await _wait_status(
            api1,
            lambda b: _session_state(b) == "needs_attention",
            "déconnexion fin de flux séance 1",
            deadline_s=3400.0,
        )
        session_na = body_na.get("session")
        assert isinstance(session_na, dict), "séance absente du statut"
        backend_session_id = str(session_na["backend_session_id"])

        # L'arrêt attend la complétion (flush + purge) : la réponse porte
        # l'état final ; après ``done``, la séance n'apparaît plus au statut.
        resp = await api1.post("/v1/session/stop")
        assert resp.status_code == 200, resp.text
        stop_body: dict[str, object] = resp.json()
        assert stop_body["state"] == "done", stop_body

        # Pannes réellement subies par l'uploader (aucune perte silencieuse).
        counters = core1.metrics.snapshot()["counters"]
        assert counters["upload_failures"] > 0, counters

        # Outbox vidée : tout a été envoyé, acquitté et purgé.
        stats = await core1.outbox_stats()
        assert stats["pending_blocks"] == 0, stats
        assert stats["inflight_blocks"] == 0, stats
        assert stats["rejected_blocks"] == 0, stats

        # Cohérence agent ↔ serveur : comptage et trous.
        ing = (await backend.get(f"/api/v1/sessions/{backend_session_id}/ingestion/")).json()
        server_blocks = sum(d["blocks_received"] for d in ing["devices"])
        assert server_blocks == counters["blocks_acked"], (server_blocks, counters)
        for device in ing["devices"]:
            assert device["missing_sequences"] == [], device
        # Pertes capteur déclarées : comptées par l'agent, vues par le serveur.
        server_dropped = sum(d["dropped_samples"] for d in ing["devices"])
        assert server_dropped > 0, "aucune perte simulée n'a été déclarée"
        assert server_dropped == counters["samples_dropped"], (server_dropped, counters)

        stop1.set()
        await asyncio.wait_for(daemon_task, timeout=60)
    finally:
        await api1.aclose()

    # -- Séance 2 : « kill -9 » en pleine séance --------------------------------
    core2 = _build_core(
        fake_clock, fake_app, outbox_path, FlakySyntheticAdapter(total_frames=S2_FRAMES)
    )
    await core2.start()
    api2 = _local_api(core2)
    try:
        await _start_session(api2, athlete_id)
        # L'outbox s'alimente plus vite que l'envoi : il y a des blocs à sauver.
        body2 = await _wait_status(
            api2,
            lambda b: _frames(b) >= 2000 and _outbox_pending(b) >= 1,
            "séance 2 : blocs en attente",
        )
        session2 = body2.get("session")
        assert isinstance(session2, dict), "aucune séance active"
        backend_session_id_2 = str(session2["backend_session_id"])
    finally:
        await api2.aclose()

    # « kill -9 » : annulation brutale des tâches, sans arrêt propre.
    await _kill_process()
    # La mort du processus libère les poignées de fichiers (SQLite, sockets).
    await core2.outbox.aclose()
    await core2.client.aclose()
    await core2._token_client.aclose()

    # -- Séance 3 : redémarrage, récupération et complétion ---------------------
    core3 = _build_core(fake_clock, fake_app, outbox_path, FlakySyntheticAdapter(total_frames=None))
    await core3.start()
    assert core3.orchestrator is not None, "séance 2 non récupérée après le crash"
    assert core3.orchestrator.state is SessionState.RECORDING
    api3 = _local_api(core3)
    try:
        body3 = (await api3.post("/v1/session/resume")).json()
        assert body3["state"] == "done", body3

        stats = await core3.outbox_stats()
        assert stats["pending_blocks"] == 0, stats
        assert stats["inflight_blocks"] == 0, stats
        assert stats["rejected_blocks"] == 0, stats

        # Séance 2 côté serveur : aucun trou, aucun doublon.
        ing2 = (await backend.get(f"/api/v1/sessions/{backend_session_id_2}/ingestion/")).json()
        assert ing2["devices"], "aucune donnée reçue pour la séance 2"
        for device in ing2["devices"]:
            assert device["missing_sequences"] == [], device
            assert device["blocks_received"] == device["last_sequence"] + 1, device
    finally:
        await api3.aclose()

    # Arrêt propre du « nouveau processus ».
    await core3.shutdown()
