"""Tests du bus d'événements de séance (P08)."""

from __future__ import annotations

import asyncio
import datetime as dt

import pytest

from emg_agent.sessions.events import EventBus, SessionEventKind


@pytest.fixture()
def clock() -> list[dt.datetime]:
    return [dt.datetime(2026, 11, 12, 10, 0, tzinfo=dt.UTC)]


@pytest.fixture()
def bus(clock: list[dt.datetime]) -> EventBus:
    def now() -> dt.datetime:
        return clock[-1]

    return EventBus(now=now)


@pytest.mark.asyncio
async def test_publish_reach_subscribers(bus: EventBus, clock: list[dt.datetime]) -> None:
    q1 = bus.subscribe()
    q2 = bus.subscribe()
    assert bus.subscriber_count == 2

    event = bus.publish(
        SessionEventKind.STATE_CHANGED, session_id="s1", old="idle", new="preparing"
    )
    assert event.kind is SessionEventKind.STATE_CHANGED
    assert event.session_id == "s1"
    assert event.at == clock[-1]
    assert event.payload == {"old": "idle", "new": "preparing"}

    got1 = await asyncio.wait_for(q1.get(), 1)
    got2 = await asyncio.wait_for(q2.get(), 1)
    assert (got1, got2) == (event, event)


@pytest.mark.asyncio
async def test_unsubscribe_stops_delivery(bus: EventBus) -> None:
    q = bus.subscribe()
    other = bus.subscribe()
    bus.unsubscribe(q)

    bus.publish(SessionEventKind.ALERT, message="x")

    assert (await asyncio.wait_for(other.get(), 1)).kind is SessionEventKind.ALERT
    assert q.empty()


def test_history_bounded() -> None:
    bus = EventBus(history_maxlen=3)
    for i in range(5):
        bus.publish(SessionEventKind.QUALITY, index=i)
    assert [e.payload["index"] for e in bus.history] == [2, 3, 4]


def test_kind_from_string(bus: EventBus) -> None:
    event = bus.publish("upload_progress", session_id="s1", sent=10)
    assert event.kind is SessionEventKind.UPLOAD_PROGRESS
