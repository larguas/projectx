from __future__ import annotations

import numpy as np
import pytest

from emg_agent.adapters.replay import ReplayAdapter, ReplayFaults
from emg_agent.adapters.types import SampleFrame

from .contract import SensorAdapterContract


class TestReplayContract(SensorAdapterContract):
    __test__ = True

    @pytest.fixture
    def adapter(self) -> ReplayAdapter:
        return ReplayAdapter(num_frames=5, frame_size=20)


@pytest.mark.asyncio
async def test_replay_drop_duplicate_and_disorder_counters() -> None:
    # Build deterministic source frames with sequential counters
    src: list[SampleFrame] = []
    for i in range(8):
        src.append(
            SampleFrame(
                values={"emg_0": tuple(float(x) for x in range(4))},
                host_monotonic_ns=0,
                device_counter=i * 4,
            )
        )
    faults = ReplayFaults(
        seed=1,
        drop_probability=0.2,
        duplicate_probability=0.3,
        reorder_probability=0.3,
        reorder_window=3,
    )
    adapter = ReplayAdapter(frames=src, faults=faults, frame_size=4)
    desc = (await adapter.discover())[0]
    await adapter.connect(desc)
    out = [f async for f in adapter.stream()]
    assert out
    counters = [f.device_counter for f in out]
    # frames carry the counters they were produced with (fault injection may reorder/dup/drop)
    assert all(c in {i * 4 for i in range(8)} for c in counters)
    # with this seed we expect some effect: not identical ordered stream of all
    expected = [i * 4 for i in range(8)]
    assert counters != expected or len(out) != len(expected)


@pytest.mark.asyncio
async def test_replay_counter_wraparound() -> None:
    src = [
        SampleFrame(values={"ch": (1.0,)}, host_monotonic_ns=0, device_counter=i) for i in range(10)
    ]
    adapter = ReplayAdapter(frames=src, faults=ReplayFaults(counter_wrap_at=5), frame_size=1)
    desc = (await adapter.discover())[0]
    await adapter.connect(desc)
    out = [f async for f in adapter.stream()]
    counters = [f.device_counter for f in out]
    assert counters == [0, 1, 2, 3, 4, 0, 1, 2, 3, 4]


@pytest.mark.asyncio
async def test_replay_disconnect_at_t() -> None:
    from emg_agent.adapters.base import AdapterDisconnected

    src = [
        SampleFrame(values={"ch": (1.0,)}, host_monotonic_ns=0, device_counter=i) for i in range(10)
    ]
    adapter = ReplayAdapter(
        frames=src, faults=ReplayFaults(disconnect_after_frames=3), frame_size=1
    )
    desc = (await adapter.discover())[0]
    await adapter.connect(desc)
    frames = []
    with pytest.raises(AdapterDisconnected):
        async for f in adapter.stream():
            frames.append(f)
    assert len(frames) == 3


@pytest.mark.asyncio
async def test_replay_npz_file(tmp_path) -> None:  # type: ignore[no-untyped-def]
    path = tmp_path / "rec.npz"
    np.savez(path, emg_0=np.arange(20, dtype=float), emg_1=np.arange(20, dtype=float) + 100)
    adapter = ReplayAdapter(path=path, frame_size=10)
    desc = (await adapter.discover())[0]
    await adapter.connect(desc)
    out = [f async for f in adapter.stream()]
    assert len(out) == 2
    assert set(out[0].values.keys()) == {"emg_0", "emg_1"}
    assert len(out[0].values["emg_0"]) == 10
    assert out[0].device_counter == 0
    assert out[1].device_counter == 10


@pytest.mark.asyncio
async def test_replay_csv_file(tmp_path) -> None:  # type: ignore[no-untyped-def]
    path = tmp_path / "rec.csv"
    path.write_text("1,2\n3,4\n5,6\n7,8\n", encoding="utf-8")
    adapter = ReplayAdapter(path=path, frame_size=2, channel_ids=["a", "b"])
    desc = (await adapter.discover())[0]
    await adapter.connect(desc)
    out = [f async for f in adapter.stream()]
    assert len(out) == 2
    assert out[0].values["a"] == (1.0, 3.0)
    assert out[0].values["b"] == (2.0, 4.0)
