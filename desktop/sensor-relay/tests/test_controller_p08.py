"""Tests de la machine à états de séance (P08)."""

from __future__ import annotations

import asyncio
import datetime as dt
from pathlib import Path

import pytest

from emg_agent.sessions.controller import (
    InvalidTransitionError,
    SessionController,
    SessionState,
)
from emg_agent.sessions.events import EventBus, SessionEventKind
from emg_agent.storage.outbox import OutboxStore


@pytest.fixture()
def outbox(tmp_path: Path) -> OutboxStore:
    return OutboxStore(tmp_path / "agent.db")


@pytest.fixture()
def clock() -> list[dt.datetime]:
    return [dt.datetime(2026, 11, 12, 10, 0, tzinfo=dt.UTC)]


@pytest.fixture()
def bus(clock: list[dt.datetime]) -> EventBus:
    def now() -> dt.datetime:
        return clock[-1]

    return EventBus(now=now)


async def _make_controller(outbox: OutboxStore, bus: EventBus) -> SessionController:
    controller = SessionController(outbox, bus)
    await controller.create(athlete_id="ath_1")
    return controller


@pytest.mark.asyncio
async def test_happy_path_transitions(outbox: OutboxStore, bus: EventBus) -> None:
    controller = await _make_controller(outbox, bus)
    for state in (
        SessionState.PREPARING,
        SessionState.READY,
        SessionState.RECORDING,
        SessionState.STOPPING,
        SessionState.FLUSHING,
        SessionState.COMPLETING,
        SessionState.DONE,
    ):
        await controller.transition(state)
    assert controller.state is SessionState.DONE


@pytest.mark.asyncio
async def test_invalid_transition_raises(outbox: OutboxStore, bus: EventBus) -> None:
    controller = await _make_controller(outbox, bus)
    with pytest.raises(InvalidTransitionError):
        await controller.transition(SessionState.RECORDING)  # idle → recording interdit
    assert controller.state is SessionState.IDLE


_HAPPY_PATH = (
    SessionState.PREPARING,
    SessionState.READY,
    SessionState.RECORDING,
    SessionState.STOPPING,
    SessionState.FLUSHING,
    SessionState.COMPLETING,
)


@pytest.mark.asyncio
async def test_failed_cancelled_from_any_active_state(outbox: OutboxStore, bus: EventBus) -> None:
    targets = {state: state for state in _HAPPY_PATH}
    targets[SessionState.NEEDS_ATTENTION] = SessionState.READY  # joignable depuis ready

    for start, from_state in targets.items():
        controller = await _make_controller(outbox, bus)
        for step in _HAPPY_PATH:
            await controller.transition(step)
            if step is from_state:
                break
        if start is not from_state:
            await controller.transition(start)
        assert controller.state is start
        for terminal in (SessionState.FAILED, SessionState.CANCELLED):
            assert controller.can_transition(terminal)


@pytest.mark.asyncio
async def test_terminal_states_are_dead_ends(outbox: OutboxStore, bus: EventBus) -> None:
    controller = await _make_controller(outbox, bus)
    await controller.transition(SessionState.PREPARING)
    await controller.transition(SessionState.CANCELLED)
    with pytest.raises(InvalidTransitionError):
        await controller.transition(SessionState.READY)


@pytest.mark.asyncio
async def test_needs_attention_round_trips(outbox: OutboxStore, bus: EventBus) -> None:
    controller = await _make_controller(outbox, bus)
    await controller.transition(SessionState.PREPARING)
    await controller.transition(SessionState.READY)
    await controller.transition(SessionState.RECORDING)

    await controller.transition(SessionState.NEEDS_ATTENTION, reason="capteur_perdu")
    assert controller.state is SessionState.NEEDS_ATTENTION
    # reconnexion → reprise de l'enregistrement
    await controller.transition(SessionState.RECORDING)
    # « arrêter et terminer » depuis needs_attention
    await controller.transition(SessionState.STOPPING)


@pytest.mark.asyncio
async def test_state_persisted_on_every_transition(outbox: OutboxStore, bus: EventBus) -> None:
    controller = await _make_controller(outbox, bus)
    await controller.transition(SessionState.PREPARING)
    row = await outbox.get_local_session(controller.local_id)
    assert row is not None and row["state"] == "preparing" and row["athlete_id"] == "ath_1"


@pytest.mark.asyncio
async def test_restore_after_restart(outbox: OutboxStore, bus: EventBus) -> None:
    controller = await _make_controller(outbox, bus)
    await controller.transition(SessionState.PREPARING)
    await controller.transition(SessionState.READY)
    await controller.set_context(server_session_id="srv_1", session_type="training")

    fresh = SessionController(outbox, bus, local_id=controller.local_id)
    state = await fresh.restore()
    assert state is SessionState.READY
    assert fresh.context["server_session_id"] == "srv_1"


@pytest.mark.asyncio
async def test_recoverable_lists_active_sessions(outbox: OutboxStore, bus: EventBus) -> None:
    controller = await _make_controller(outbox, bus)
    await controller.transition(SessionState.PREPARING)
    await controller.transition(SessionState.READY)
    await controller.transition(SessionState.RECORDING)

    rows = await SessionController.recoverable(outbox)
    assert [row["local_id"] for row in rows] == [controller.local_id]

    await controller.transition(SessionState.STOPPING)
    await controller.transition(SessionState.FLUSHING)
    await controller.transition(SessionState.COMPLETING)
    await controller.transition(SessionState.DONE)
    assert await SessionController.recoverable(outbox) == []


@pytest.mark.asyncio
async def test_state_changed_events_on_bus(outbox: OutboxStore, bus: EventBus) -> None:
    controller = await _make_controller(outbox, bus)
    queue = bus.subscribe()
    await controller.transition(SessionState.PREPARING, why="test")

    event = await asyncio.wait_for(queue.get(), 1)
    assert event.kind is SessionEventKind.STATE_CHANGED
    assert event.session_id == controller.local_id
    assert event.payload["old"] == "idle"
    assert event.payload["new"] == "preparing"
    assert event.payload["why"] == "test"
