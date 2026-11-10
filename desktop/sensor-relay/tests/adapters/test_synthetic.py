from __future__ import annotations

import pytest

from emg_agent.adapters.synthetic import SyntheticAdapter

from .contract import SensorAdapterContract


class TestSyntheticContract(SensorAdapterContract):
    __test__ = True

    @pytest.fixture
    def adapter(self) -> SyntheticAdapter:
        return SyntheticAdapter(num_frames=5, frame_size=20)


@pytest.mark.asyncio
async def test_synthetic_generates_configured_channels() -> None:
    adapter = SyntheticAdapter(emg_channels=3, imu_channels=2, num_frames=2, frame_size=10)
    desc = (await adapter.discover())[0]
    info = await adapter.connect(desc)
    assert len(info.channels) == 5
    frames = []
    async for f in adapter.stream():
        frames.append(f)
    assert frames
    assert set(frames[0].values.keys()) == {"emg_0", "emg_1", "emg_2", "acc_0", "acc_1"}
    assert all(len(v) == 10 for v in frames[0].values.values())


@pytest.mark.asyncio
async def test_synthetic_deterministic_with_seed() -> None:
    async def collect(seed: int):  # type: ignore[no-untyped-def]
        a = SyntheticAdapter(seed=seed, num_frames=2, frame_size=8)
        d = (await a.discover())[0]
        await a.connect(d)
        out = [f async for f in a.stream()]
        await a.disconnect()
        return out

    a = await collect(42)
    b = await collect(42)
    c = await collect(7)
    assert a[0].values == b[0].values
    assert a[0].values != c[0].values


@pytest.mark.asyncio
async def test_synthetic_disconnect_after_frames_raises() -> None:
    from emg_agent.adapters.base import AdapterDisconnected

    adapter = SyntheticAdapter(num_frames=50, frame_size=5, disconnect_after_frames=2)
    desc = (await adapter.discover())[0]
    await adapter.connect(desc)
    frames = []
    with pytest.raises(AdapterDisconnected):
        async for f in adapter.stream():
            frames.append(f)
    assert len(frames) == 2
