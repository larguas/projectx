"""Suite de contrat réutilisable pour tout adaptateur capteur (P03/P10/P11)."""

from __future__ import annotations

import pytest

from emg_agent.adapters.base import AdapterError, SensorAdapter
from emg_agent.adapters.types import AdapterEvent, SampleFrame, SensorDescriptor, SensorInfo
from emg_agent.protocol.models import ConnectionType


class SensorAdapterContract:
    """Tests de contrat communs. Les sous-classes fournissent l'adaptateur."""

    __test__ = False

    @pytest.fixture
    def adapter(self) -> SensorAdapter:  # pragma: no cover - abstract
        raise NotImplementedError

    async def _first_descriptor(self, adapter: SensorAdapter) -> SensorDescriptor:
        descriptors = await adapter.discover()
        assert descriptors, "discover() doit retourner au moins un capteur"
        assert isinstance(descriptors[0], SensorDescriptor)
        return descriptors[0]

    @pytest.mark.asyncio
    async def test_discover_returns_descriptors(self, adapter: SensorAdapter) -> None:
        descriptors = await adapter.discover()
        assert isinstance(descriptors, list)
        assert all(isinstance(d, SensorDescriptor) for d in descriptors)
        assert descriptors

    @pytest.mark.asyncio
    async def test_connect_and_info(self, adapter: SensorAdapter) -> None:
        desc = await self._first_descriptor(adapter)
        info = await adapter.connect(desc)
        assert isinstance(info, SensorInfo)
        assert adapter.info() == info
        await adapter.disconnect()

    @pytest.mark.asyncio
    async def test_stream_yields_frames(self, adapter: SensorAdapter) -> None:
        desc = await self._first_descriptor(adapter)
        await adapter.connect(desc)
        frames: list[SampleFrame] = []
        async for frame in adapter.stream():
            frames.append(frame)
            if len(frames) >= 2:
                break
        assert frames, "stream() doit produire au moins une trame"
        for frame in frames:
            assert isinstance(frame, SampleFrame)
            assert frame.values
            assert isinstance(frame.host_monotonic_ns, int)
        await adapter.disconnect()

    @pytest.mark.asyncio
    async def test_disconnect_is_clean(self, adapter: SensorAdapter) -> None:
        desc = await self._first_descriptor(adapter)
        await adapter.connect(desc)
        await adapter.disconnect()
        # après déconnexion, info peut être conservée ou non, mais pas d'exception

    @pytest.mark.asyncio
    async def test_errors_are_typed(self, adapter: SensorAdapter) -> None:
        # connecter un descripteur invalide doit lever AdapterError (typé)
        bad = SensorDescriptor(
            identifier="__does_not_exist__",
            name="x",
            transport=desc_transport(adapter),
        )
        with pytest.raises(AdapterError):
            await adapter.connect(bad)

    @pytest.mark.asyncio
    async def test_events_are_emitted(self, adapter: SensorAdapter) -> None:
        desc = await self._first_descriptor(adapter)
        await adapter.connect(desc)
        # drain at least connect event if available quickly
        # events() is an async iterator; consume non-blocking-ish via wait_for
        import asyncio

        async def _first() -> AdapterEvent | None:
            async for ev in adapter.events():
                return ev
            return None

        try:
            ev = await asyncio.wait_for(_first(), timeout=0.5)
        except TimeoutError:
            ev = None
        # not all adapters must emit, but if emitted it must be typed
        if ev is not None:
            assert isinstance(ev, AdapterEvent)
        await adapter.disconnect()


def desc_transport(adapter: SensorAdapter) -> "ConnectionType":
    return ConnectionType.OTHER
