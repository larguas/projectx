from __future__ import annotations

import asyncio
from collections.abc import AsyncIterator

import pytest

from emg_agent.adapters.base import AdapterDisconnected
from emg_agent.adapters.synthetic import SyntheticAdapter
from emg_agent.adapters.types import (
    AdapterEvent,
    AdapterEventKind,
    SampleFrame,
    SensorDescriptor,
    SensorInfo,
)
from emg_agent.devices.manager import DeviceManager, ManagedConnection


class FlakyAdapter(SyntheticAdapter):
    """Se déconnecte une fois puis fonctionne."""

    name = "flaky"

    def __init__(self) -> None:
        super().__init__(num_frames=3, frame_size=5, descriptor_id="flaky-1")
        self.connect_count = 0
        self.fail_first_stream = True

    async def connect(self, descriptor: SensorDescriptor) -> SensorInfo:
        self.connect_count += 1
        # reset stream behavior on reconnect
        if self.connect_count > 1:
            self.fail_first_stream = False
            self._num_frames = 3
        return await super().connect(descriptor)

    async def stream(self) -> AsyncIterator[SampleFrame]:
        if self.fail_first_stream and self._emitted == 0 and self.connect_count == 1:
            # emit one frame then disconnect
            async for f in super().stream():
                yield f
                self._connected = False
                raise AdapterDisconnected("flaky disconnect")
            return
        async for f in super().stream():
            yield f


@pytest.mark.asyncio
async def test_reconnection_backoff_events_and_stop() -> None:
    sleeps: list[float] = []

    async def fake_sleep(delay: float) -> None:
        sleeps.append(delay)

    manager = DeviceManager(sleep=fake_sleep, base_backoff=0.5, max_backoff=2.0)
    adapter = FlakyAdapter()
    manager.register(adapter)
    desc = (await adapter.discover())[0]
    conn = await manager.connect(desc)

    events: list[AdapterEvent] = []

    async def collect_events() -> None:
        async for ev in conn.events():
            events.append(ev)

    async def collect_frames() -> None:
        async for _ in conn.frames():
            pass

    et = asyncio.create_task(collect_events())
    ft = asyncio.create_task(collect_frames())
    await asyncio.sleep(0.05)
    # stop after first reconnect attempt scheduling/execution
    await manager.disconnect(desc.identifier)
    await asyncio.wait_for(et, timeout=1)
    await asyncio.wait_for(ft, timeout=1)

    kinds = [e.kind for e in events]
    assert AdapterEventKind.CONNECTED in kinds
    assert AdapterEventKind.DISCONNECTED in kinds or AdapterEventKind.RECONNECTING in kinds
    # backoff should be capped/base-based
    if sleeps:
        assert sleeps[0] == pytest.approx(0.5)
        assert all(s <= 2.0 for s in sleeps)


@pytest.mark.asyncio
async def test_two_sensors_simultaneously() -> None:
    manager = DeviceManager()
    a1 = SyntheticAdapter(descriptor_id="s1", num_frames=3, frame_size=5, seed=1)
    a2 = SyntheticAdapter(descriptor_id="s2", num_frames=3, frame_size=5, seed=2)
    manager.register(a1)
    manager.register(a2)
    descs = await manager.scan()
    assert len(descs) == 2
    c1 = await manager.connect(next(d for d in descs if d.identifier == "s1"))
    c2 = await manager.connect(next(d for d in descs if d.identifier == "s2"))

    async def count(conn: "ManagedConnection") -> int:
        n = 0
        async for _ in conn.frames():
            n += 1
        return n

    n1, n2 = await asyncio.gather(count(c1), count(c2))
    assert n1 == 3
    assert n2 == 3
    await manager.close()
