"""P08 — orchestrateur de séance : enregistrement, arrêt, reprise (faux backend)."""

from __future__ import annotations

import asyncio
from collections.abc import AsyncIterator, Callable
from pathlib import Path

import httpx
import pytest
from fastapi import FastAPI

from emg_agent.adapters.types import (
    AdapterEvent,
    AdapterEventKind,
    ChannelSpec,
    SampleFrame,
    SensorInfo,
)
from emg_agent.authentication.session import AuthSession, SessionAuth
from emg_agent.authentication.token_store import TokenStore
from emg_agent.authentication.types import TokenPair
from emg_agent.pipeline import PipelineConfig, RecordingPipeline
from emg_agent.protocol.models import ConnectionType, DataType
from emg_agent.sessions.calibration import CalibrationPlan
from emg_agent.sessions.controller import SessionState
from emg_agent.sessions.events import EventBus, SessionEventKind
from emg_agent.sessions.orchestrator import (
    DECISION_OPTIONS,
    SENSOR_DECISION_OPTIONS,
    SessionOrchestrator,
    StartOptions,
)
from emg_agent.storage.outbox import OutboxStore
from emg_agent.transport.client import BackendClient, Conflict
from emg_agent.transport.uploader import Uploader, UploadResult
from fake_backend.app import FakeBackendState, create_app
from fake_backend.clock import FakeClock

BASE = "http://fake-backend"

Bundle = tuple[httpx.AsyncClient, httpx.AsyncClient, FastAPI, FakeBackendState]


@pytest.fixture()
async def fake_bundle(fake_state: FakeBackendState) -> AsyncIterator[Bundle]:
    app = create_app(state=fake_state)
    async with (
        httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url=BASE) as browser,
        httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url=BASE) as tokens,
    ):
        yield browser, tokens, app, fake_state


@pytest.fixture()
def token_store() -> TokenStore:
    return TokenStore(BASE, insecure_file_store=True)


async def _login(fake_bundle: Bundle, store: TokenStore, now: Callable[[], float]) -> BackendClient:
    browser, tokens_client, app, state = fake_bundle
    response = await browser.post(
        f"{BASE}/api/v1/auth/device/code/", json={"client_type": "pc_agent"}
    )
    assert response.status_code == 201
    body = response.json()
    state.approve(body["user_code"], approve=True)
    response = await browser.post(
        f"{BASE}/api/v1/auth/device/token/", json={"device_code": body["device_code"]}
    )
    assert response.status_code == 200
    payload = response.json()
    pair = TokenPair(access=payload["access"], refresh=payload["refresh"])
    session = AuthSession(tokens_client, BASE, store, now=now)
    await session.login(pair)
    auth = SessionAuth(session)
    return BackendClient(
        BASE,
        auth=auth,
        client=httpx.AsyncClient(
            transport=httpx.ASGITransport(app=app), base_url=f"{BASE}/api/v1", auth=auth
        ),
    )


@pytest.fixture()
async def api(
    fake_bundle: Bundle, token_store: TokenStore, fake_clock: FakeClock
) -> AsyncIterator[BackendClient]:
    client = await _login(fake_bundle, token_store, fake_clock.now)
    try:
        yield client
    finally:
        await client.aclose()


def _sensor() -> SensorInfo:
    return SensorInfo(
        model_code="m",
        serial_number=None,
        firmware=None,
        channels=(
            ChannelSpec(id="emg_0", data_type=DataType.EMG_RAW, units="uV", sample_rate=100.0),
        ),
    )


def make_frames(n: int) -> AsyncIterator[SampleFrame]:
    async def _gen() -> AsyncIterator[SampleFrame]:
        for i in range(n):
            yield SampleFrame(
                values={"emg_0": tuple(float(x % 90) for x in range(10))},
                host_monotonic_ns=0,
                device_counter=i * 10,
            )

    return _gen()


def endless_frames() -> AsyncIterator[SampleFrame]:
    async def _gen() -> AsyncIterator[SampleFrame]:
        i = 0
        while True:
            yield SampleFrame(
                values={"emg_0": tuple(float(x % 90) for x in range(10))},
                host_monotonic_ns=0,
                device_counter=i * 10,
            )
            i += 1
            await asyncio.sleep(0.02)

    return _gen()


class Harness:
    """Orchestrateur + outbox + pipeline branchés sur le faux backend."""

    def __init__(self, tmp_path: Path, api: BackendClient, **kwargs: object) -> None:
        self.store = OutboxStore(tmp_path / "agent.db")
        self.bus = EventBus()
        self.uploader = Uploader(api, self.store)
        self.orch = SessionOrchestrator(
            client=api,
            outbox=self.store,
            uploader=self.uploader,
            bus=self.bus,
            **kwargs,  # type: ignore[arg-type]
        )

    def factory(self) -> Callable[[str], RecordingPipeline]:
        store = self.store

        def _build(server_id: str) -> RecordingPipeline:
            cfg = PipelineConfig(
                session_id=server_id,
                device_id="dev_1",
                sensor_info=_sensor(),
                connection_type=ConnectionType.OTHER,
                block_duration_ms=100,
                sequence_store=store,
            )
            return RecordingPipeline(cfg, store)

        return _build

    async def start(self, athlete_id: str, frames: int = 30, **options: object) -> None:
        opts = StartOptions(athlete_id=athlete_id, session_type="training", **options)  # type: ignore[arg-type]
        await self.orch.start(opts, self.factory(), make_frames(frames))

    async def wait_blocks(self, minimum: int = 1) -> None:
        server_id = self.orch.backend_session_id
        assert server_id is not None
        for _ in range(200):
            stats = await self.store.pending_stats(server_id)
            if stats.pending_blocks + stats.inflight_blocks >= minimum:
                return
            await asyncio.sleep(0.01)
        raise AssertionError("aucun bloc dans l'outbox")

    async def aclose(self) -> None:
        await self.store.aclose()


@pytest.mark.asyncio
async def test_start_stop_happy_path(tmp_path: Path, api: BackendClient) -> None:
    athlete = await api.create_athlete({"first_name": "Ana"})
    h = Harness(tmp_path, api)
    try:
        await h.start(athlete.id)
        assert h.orch.state is SessionState.RECORDING
        await h.wait_blocks()
        outcome = await h.orch.stop()
        assert outcome.state is SessionState.DONE and outcome.completed
        server_id = h.orch.backend_session_id
        assert server_id is not None
        info = await api.get_session(server_id)
        assert info.status == "completed"
        stats = await h.store.pending_stats(server_id)
        assert stats.pending_blocks == 0 and stats.inflight_blocks == 0
        kinds = [e.kind for e in h.bus.history]
        assert SessionEventKind.STATE_CHANGED in kinds
    finally:
        await h.aclose()


@pytest.mark.asyncio
async def test_stop_offline_persists_completing_then_resumes(
    tmp_path: Path, api: BackendClient, fake_bundle: Bundle
) -> None:
    _, _, _, state = fake_bundle
    athlete = await api.create_athlete({"first_name": "Ana"})
    h = Harness(tmp_path, api, flush_stall_s=0.2)
    try:
        await h.start(athlete.id)
        await h.wait_blocks()
        state.config.fault_5xx_rate = 1.0  # réseau coupé pendant le vidage
        outcome = await h.orch.stop()
        assert outcome.state is SessionState.COMPLETING and outcome.offline
        server_id = h.orch.backend_session_id
        assert server_id is not None
        stats = await h.store.pending_stats(server_id)
        assert stats.pending_blocks + stats.inflight_blocks > 0
        state.config.fault_5xx_rate = 0.0  # réseau rétabli
        resumed = await h.orch.resume_completion()
        assert resumed.state is SessionState.DONE and resumed.completed
        info = await api.get_session(server_id)
        assert info.status == "completed"
    finally:
        await h.aclose()


@pytest.mark.asyncio
async def test_flush_deadline_asks_decision_then_force_finish(
    tmp_path: Path, api: BackendClient
) -> None:
    athlete = await api.create_athlete({"first_name": "Ana"})
    h = Harness(tmp_path, api, flush_deadline_s=0.3)
    try:
        await h.start(athlete.id, frames=10)
        await h.wait_blocks(minimum=10)

        async def slow_pump(session_id: str) -> UploadResult:
            entries = await h.store.claim_batch(session_id, max_blocks=1)
            if entries:
                await h.store.mark_acked(session_id, [e.sequence_number for e in entries])
            await asyncio.sleep(0.05)
            return UploadResult()

        h.uploader.pump_session = slow_pump  # type: ignore[method-assign]
        outcome = await h.orch.stop()
        assert outcome.state is SessionState.COMPLETING
        assert outcome.deadline_reached and not outcome.offline
        decisions = [e for e in h.bus.history if e.kind is SessionEventKind.DECISION_REQUIRED]
        assert decisions and decisions[-1].payload["options"] == list(DECISION_OPTIONS)

        forced = await h.orch.force_finish()
        assert forced.state is SessionState.DONE and forced.completed
        server_id = h.orch.backend_session_id
        assert server_id is not None
        info = await api.get_session(server_id)
        assert info.status == "completed"
    finally:
        await h.aclose()


@pytest.mark.asyncio
async def test_flush_waits_for_concurrent_pump_inflight(tmp_path: Path, api: BackendClient) -> None:
    """Le vidage attend les blocs qu'une boucle d'envoi concurrente détient."""
    athlete = await api.create_athlete({"first_name": "Ana"})
    h = Harness(tmp_path, api)
    try:
        await h.start(athlete.id, frames=10)
        await h.wait_blocks(minimum=10)  # tous les blocs sont écrits
        server_id = h.orch.backend_session_id
        assert server_id is not None

        # Le vidage n'envoie rien lui-même : les blocs sont détenus par une
        # autre boucle d'envoi qui met du temps à obtenir les accusés.
        async def idle_pump(session_id: str) -> UploadResult:
            return UploadResult()

        h.uploader.pump_session = idle_pump  # type: ignore[method-assign]

        async def external_pump() -> None:
            entries = await h.store.claim_batch(server_id, max_blocks=50)
            assert len(entries) == 10
            await asyncio.sleep(0.3)  # envoi en cours : aucun accusé entre-temps
            await h.store.mark_acked(server_id, [e.sequence_number for e in entries])

        task = asyncio.create_task(external_pump())
        outcome = await h.orch.stop()
        await task
        assert outcome.state is SessionState.DONE and outcome.completed
    finally:
        await h.aclose()


@pytest.mark.asyncio
async def test_cancel_from_recording(tmp_path: Path, api: BackendClient) -> None:
    athlete = await api.create_athlete({"first_name": "Ana"})
    h = Harness(tmp_path, api)
    try:
        await h.start(athlete.id)
        assert await h.orch.cancel() is SessionState.CANCELLED
        server_id = h.orch.backend_session_id
        assert server_id is not None
        info = await api.get_session(server_id)
        assert info.status == "cancelled"
    finally:
        await h.aclose()


@pytest.mark.asyncio
async def test_web_conflict_during_flush(tmp_path: Path, api: BackendClient) -> None:
    athlete = await api.create_athlete({"first_name": "Ana"})
    h = Harness(tmp_path, api)
    try:
        await h.start(athlete.id, frames=5)
        await h.wait_blocks(minimum=5)
        server_id = h.orch.backend_session_id
        assert server_id is not None
        await api.complete_session(server_id)  # fermée depuis le web

        async def conflict_pump(session_id: str) -> UploadResult:
            raise Conflict("fermée")

        h.uploader.pump_session = conflict_pump  # type: ignore[method-assign]
        outcome = await h.orch.stop()
        assert outcome.state is SessionState.DONE and outcome.completed
        alerts = [e for e in h.bus.history if e.kind is SessionEventKind.ALERT]
        assert any(e.payload.get("code") == "session_web" for e in alerts)
    finally:
        await h.aclose()


async def _wait_state(orch: SessionOrchestrator, state: SessionState) -> bool:
    for _ in range(300):
        if orch.state is state:
            return True
        await asyncio.sleep(0.01)
    return False


async def _wait_event(bus: EventBus, kind: SessionEventKind) -> bool:
    """Attend un événement dans l'historique (la publication suit l'état)."""
    for _ in range(300):
        if any(e.kind is kind for e in bus.history):
            return True
        await asyncio.sleep(0.01)
    return False


@pytest.mark.asyncio
async def test_sensor_disconnect_grace_needs_attention(tmp_path: Path, api: BackendClient) -> None:
    athlete = await api.create_athlete({"first_name": "Ana"})
    h = Harness(tmp_path, api, reconnect_grace_s=0.2)
    events: asyncio.Queue[AdapterEvent] = asyncio.Queue()

    async def event_stream() -> AsyncIterator[AdapterEvent]:
        while True:
            yield await events.get()

    try:
        opts = StartOptions(athlete_id=athlete.id, session_type="training")
        await h.orch.start(opts, h.factory(), endless_frames(), events=event_stream())
        assert h.orch.state is SessionState.RECORDING

        events.put_nowait(AdapterEvent(kind=AdapterEventKind.DISCONNECTED))
        assert await _wait_state(h.orch, SessionState.NEEDS_ATTENTION)
        assert await _wait_event(h.bus, SessionEventKind.DECISION_REQUIRED)
        decisions = [e for e in h.bus.history if e.kind is SessionEventKind.DECISION_REQUIRED]
        assert decisions and decisions[-1].payload["options"] == list(SENSOR_DECISION_OPTIONS)

        events.put_nowait(AdapterEvent(kind=AdapterEventKind.CONNECTED))
        assert await _wait_state(h.orch, SessionState.RECORDING)
        kinds = [e.kind for e in h.bus.history]
        assert SessionEventKind.SENSOR_DISCONNECTED in kinds
        assert SessionEventKind.SENSOR_CONNECTED in kinds
    finally:
        await h.orch.cancel()
        await h.aclose()


@pytest.mark.asyncio
async def test_clean_stream_end_triggers_needs_attention(
    tmp_path: Path, api: BackendClient
) -> None:
    """Flux terminé proprement (capteur parti, pas de reconnexion).

    La grâce doit se dérouler jusqu'à ``needs_attention`` — et non être
    annulée par la fin du flux d'événements (régression soak P13 : séance
    bloquée en ``recording`` après épuisement du capteur simulé).
    """
    athlete = await api.create_athlete({"first_name": "Ana"})
    h = Harness(tmp_path, api, reconnect_grace_s=0.2)

    async def event_stream() -> AsyncIterator[AdapterEvent]:
        yield AdapterEvent(kind=AdapterEventKind.DISCONNECTED)
        return  # fin propre du flux (sentinel côté manager)

    try:
        opts = StartOptions(athlete_id=athlete.id, session_type="training")
        await h.orch.start(opts, h.factory(), make_frames(30), events=event_stream())
        assert await _wait_state(h.orch, SessionState.NEEDS_ATTENTION), h.orch.state

        # Arrêt normal depuis ``needs_attention`` après flux terminé.
        outcome = await h.orch.stop()
        assert outcome.state is SessionState.DONE and outcome.completed
    finally:
        await h.aclose()


@pytest.mark.asyncio
async def test_markers_during_recording(tmp_path: Path, api: BackendClient) -> None:
    athlete = await api.create_athlete({"first_name": "Ana"})
    h = Harness(tmp_path, api)
    try:
        await h.start(athlete.id)
        await h.wait_blocks()
        annotation_id = await h.orch.add_marker("set_start")
        assert annotation_id > 0
        with pytest.raises(ValueError):
            await h.orch.add_marker("bogus")
        markers = [e for e in h.bus.history if e.kind is SessionEventKind.MARKER_ADDED]
        assert markers and markers[-1].payload["marker_kind"] == "set_start"
        server_id = h.orch.backend_session_id
        assert server_id is not None
        assert await h.store.annotation_stats(server_id) == (1, 0)
        outcome = await h.orch.stop()
        assert outcome.state is SessionState.DONE and outcome.completed
        assert await h.store.annotation_stats(server_id) == (0, 0)
    finally:
        await h.aclose()


@pytest.mark.asyncio
async def test_crash_recovery_finish_after_crash(tmp_path: Path, api: BackendClient) -> None:
    athlete = await api.create_athlete({"first_name": "Ana"})
    h = Harness(tmp_path, api)
    try:
        await h.start(athlete.id, frames=10)
        await h.wait_blocks(minimum=10)
        server_id = h.orch.backend_session_id
        assert server_id is not None
        await h.store.aclose()  # « kill -9 » : plus d'orchestrateur

        store2 = OutboxStore(tmp_path / "agent.db")
        bus2 = EventBus()
        uploader2 = Uploader(api, store2)
        orches = await SessionOrchestrator.recoverable(
            client=api, outbox=store2, uploader=uploader2, bus=bus2
        )
        assert len(orches) == 1
        orch2 = orches[0]
        assert orch2.state is SessionState.RECORDING
        outcome = await orch2.finish_after_crash()
        assert outcome.state is SessionState.DONE and outcome.completed
        info = await api.get_session(server_id)
        assert info.status == "completed"
        await store2.aclose()
    finally:
        await h.aclose()  # idempotent


@pytest.mark.asyncio
async def test_calibration_places_markers(tmp_path: Path, api: BackendClient) -> None:
    athlete = await api.create_athlete({"first_name": "Ana"})
    setup = await api.create_setup({"name": "Pec", "channels": []})
    h = Harness(tmp_path, api)
    try:
        opts = StartOptions(
            athlete_id=athlete.id,
            session_type="calibration",
            setup_id=setup.id,
            calibration_type="isometric",
        )
        await h.orch.start(opts, h.factory(), endless_frames())
        plan = CalibrationPlan.from_dict(
            {
                "name": "pec",
                "steps": [
                    {"kind": "rest", "duration_s": 0.05},
                    {"kind": "mvc", "reps": 2, "rep_s": 0.02, "rest_s": 0.01},
                ],
            }
        )
        task = await h.orch.start_calibration(plan)
        assert await asyncio.wait_for(task, timeout=10) == 6
        kinds = [
            e.payload["marker_kind"]
            for e in h.bus.history
            if e.kind is SessionEventKind.MARKER_ADDED
        ]
        assert kinds.count("rep_start") == 2 and kinds[-1] == "set_end"
    finally:
        await h.orch.cancel()
        await h.aclose()
