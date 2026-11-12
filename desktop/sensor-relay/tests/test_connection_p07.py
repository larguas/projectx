"""P07 — Connection Manager : états, backoff, Retry-After, reauth, décalage horloge."""

from __future__ import annotations

import asyncio
import datetime as dt
import time

import httpx
import pytest

from emg_agent.transport.client import (
    AuthRequired,
    BackendClient,
    NetworkError,
    RateLimited,
)
from emg_agent.transport.connection import BackoffPolicy, ConnectionManager, ConnectionState

BASE = "http://backend.test/api/v1"


def make_client(handler: httpx.MockTransport | None) -> BackendClient:
    transport = handler or httpx.MockTransport(lambda _r: httpx.Response(503))
    return BackendClient(BASE, client=httpx.AsyncClient(base_url=BASE, transport=transport))


# -- backoff -----------------------------------------------------------------


def test_backoff_grows_to_cap() -> None:
    policy = BackoffPolicy(base=1.0, cap=8.0)
    assert [policy.delay(i) for i in range(5)] == [1.0, 2.0, 4.0, 8.0, 8.0]


# -- états -------------------------------------------------------------------


def test_failure_then_success_transitions() -> None:
    states: list[ConnectionState] = []
    manager = ConnectionManager(make_client(None), on_state_change=states.append)
    assert manager.state is ConnectionState.OFFLINE  # état initial prudent
    manager.record_failure(NetworkError("down"))
    assert manager.state is ConnectionState.OFFLINE and states == []  # pas de transition
    manager.record_success()
    state: ConnectionState = manager.state
    assert state is ConnectionState.ONLINE and states == [ConnectionState.ONLINE]


def test_rate_limited_honours_retry_after() -> None:
    manager = ConnectionManager(make_client(None))
    manager.record_failure(RateLimited("429", retry_after=7.5))
    delay = manager.next_probe_delay()
    assert 7.0 <= delay <= 7.5


def test_retry_after_beats_backoff_then_expires() -> None:
    manager = ConnectionManager(make_client(None))
    for _ in range(4):
        manager.record_failure(NetworkError("down"))
    manager.record_failure(RateLimited("429", retry_after=2.0))
    now0 = time.monotonic()
    assert manager.next_probe_delay(now=now0) == pytest.approx(2.0, abs=0.01)
    assert manager.next_probe_delay(now=now0 + 5.0) > 2.0  # Retry-After expiré → backoff


def test_reauth_pause_and_reset() -> None:
    states: list[ConnectionState] = []
    manager = ConnectionManager(make_client(None), on_state_change=states.append)
    manager.record_failure(AuthRequired("401"))
    assert manager.state is ConnectionState.REAUTH_REQUIRED
    manager.reset_reauth()
    state: ConnectionState = manager.state
    assert state is ConnectionState.OFFLINE
    assert states == [ConnectionState.REAUTH_REQUIRED, ConnectionState.OFFLINE]


def test_jitter_within_bounds() -> None:
    manager = ConnectionManager(make_client(None), backoff=BackoffPolicy(base=10.0, cap=300.0))
    for _ in range(25):
        delay = manager.next_probe_delay(now=0.0)
        assert 5.0 <= delay <= 10.0


# -- décalage d'horloge -------------------------------------------------------


def test_clock_skew_warns_once() -> None:
    warnings: list[str] = []
    manager = ConnectionManager(make_client(None), on_warn=warnings.append)
    shifted = dt.datetime.now(dt.UTC) + dt.timedelta(seconds=12)
    for _ in range(3):
        manager.record_success(shifted)
    assert manager.clock_skew_ms is not None and manager.clock_skew_ms > 10_000
    assert len(warnings) == 1  # un seul avertissement malgré plusieurs échantillons


def test_clock_skew_below_threshold_no_warn() -> None:
    warnings: list[str] = []
    manager = ConnectionManager(make_client(None), on_warn=warnings.append)
    near = dt.datetime.now(dt.UTC) + dt.timedelta(milliseconds=300)
    manager.record_success(near)
    assert warnings == [] and (manager.clock_skew_ms or 0) < 5_000


# -- sonde --------------------------------------------------------------------


@pytest.mark.asyncio
async def test_probe_loop_recovers_after_outage() -> None:
    calls = {"n": 0}

    def health(request: httpx.Request) -> httpx.Response:
        calls["n"] += 1
        if calls["n"] <= 2:
            raise httpx.ConnectError("down")
        return httpx.Response(200, json={"status": "ok", "checks": {}})

    client = make_client(httpx.MockTransport(health))
    states: list[ConnectionState] = []
    manager = ConnectionManager(
        client,
        probe_interval=0.05,
        backoff=BackoffPolicy(base=0.01, cap=0.02),
        on_state_change=states.append,
    )
    stop = asyncio.Event()
    task = asyncio.create_task(manager.probe_loop(stop))
    for _ in range(300):
        if manager.state is ConnectionState.ONLINE:
            break
        await asyncio.sleep(0.01)
    stop.set()
    await task
    assert manager.state is ConnectionState.ONLINE
    assert ConnectionState.ONLINE in states and calls["n"] >= 3
