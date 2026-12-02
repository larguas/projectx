"""Adaptateur capteur synthétique (EMG + IMU simulés)."""

from __future__ import annotations

import asyncio
import math
import random
import time
from collections.abc import AsyncIterator

import numpy as np

from emg_agent.adapters.base import AdapterDisconnected, AdapterError, SensorAdapter
from emg_agent.adapters.types import (
    AdapterEvent,
    AdapterEventKind,
    ChannelSpec,
    SampleFrame,
    SensorDescriptor,
    SensorInfo,
)
from emg_agent.protocol.models import ConnectionType, DataType


class SyntheticAdapter(SensorAdapter):
    """Génère un flux EMG/IMU synthétique déterministe (graine)."""

    name = "synthetic"

    def __init__(
        self,
        *,
        emg_channels: int = 2,
        imu_channels: int = 0,
        sample_rate: float = 500.0,
        frame_size: int = 50,
        num_frames: int | None = 20,
        seed: int = 0,
        descriptor_id: str = "synthetic-001",
        descriptor_name: str = "Capteur synthétique",
        drop_probability: float = 0.0,
        duplicate_probability: float = 0.0,
        disconnect_after_frames: int | None = None,
        counter_wrap_at: int | None = None,
        realtime: bool = False,
        model_code: str = "synthetic",
        serial_number: str | None = "SYN-0001",
        firmware: str = "0.0.0",
    ) -> None:
        self._emg_channels = emg_channels
        self._imu_channels = imu_channels
        self._sample_rate = sample_rate
        self._frame_size = frame_size
        self._num_frames = num_frames
        self._seed = seed
        self._descriptor = SensorDescriptor(
            identifier=descriptor_id, name=descriptor_name, transport=ConnectionType.OTHER
        )
        self._drop_probability = drop_probability
        self._duplicate_probability = duplicate_probability
        self._disconnect_after_frames = disconnect_after_frames
        self._counter_wrap_at = counter_wrap_at
        self._realtime = realtime
        self._model_code = model_code
        self._serial_number = serial_number
        self._firmware = firmware
        self._info: SensorInfo | None = None
        self._connected = False
        self._disconnecting = False
        self._events: asyncio.Queue[AdapterEvent | None] = asyncio.Queue()
        self._rng = random.Random(seed)
        self._np_rng = np.random.default_rng(seed)
        self._counter = 0
        self._emitted = 0

    async def discover(self) -> list[SensorDescriptor]:
        return [self._descriptor]

    async def connect(self, descriptor: SensorDescriptor) -> SensorInfo:
        if descriptor.identifier != self._descriptor.identifier:
            raise AdapterError(f"Capteur inconnu: {descriptor.identifier}")
        channels: list[ChannelSpec] = []
        for i in range(self._emg_channels):
            channels.append(
                ChannelSpec(
                    id=f"emg_{i}",
                    data_type=DataType.EMG_RAW,
                    units="uV",
                    sample_rate=self._sample_rate,
                )
            )
        for i in range(self._imu_channels):
            channels.append(
                ChannelSpec(
                    id=f"acc_{i}",
                    data_type=DataType.IMU_ACCEL,
                    units="m/s2",
                    sample_rate=self._sample_rate,
                )
            )
        self._info = SensorInfo(
            model_code=self._model_code,
            serial_number=self._serial_number,
            firmware=self._firmware,
            channels=tuple(channels),
        )
        self._connected = True
        self._disconnecting = False
        self._counter = 0
        self._emitted = 0
        self._events = asyncio.Queue()
        self._rng = random.Random(self._seed)
        self._np_rng = np.random.default_rng(self._seed)
        await self._events.put(
            AdapterEvent(kind=AdapterEventKind.CONNECTED, descriptor=descriptor, info=self._info)
        )
        return self._info

    async def disconnect(self) -> None:
        self._disconnecting = True
        self._connected = False
        await self._events.put(
            AdapterEvent(
                kind=AdapterEventKind.DISCONNECTED,
                descriptor=self._descriptor,
                info=self._info,
            )
        )
        await self._events.put(None)

    def info(self) -> SensorInfo | None:
        return self._info

    def _make_frame(self, counter: int) -> SampleFrame:
        if self._info is None:
            raise AdapterError("Non connecté")
        n = self._frame_size
        t0 = counter
        values: dict[str, tuple[float, ...]] = {}
        for i in range(self._emg_channels):
            # bruit + salve périodique
            t = np.arange(t0, t0 + n, dtype=np.float64)
            base = self._np_rng.normal(0.0, 10.0, size=n)
            burst = 80.0 * np.sin(2.0 * math.pi * (t / (self._sample_rate * 2.0))) ** 8
            signal = base + burst * (1.0 if (i % 2 == 0) else 0.7)
            values[f"emg_{i}"] = tuple(float(x) for x in signal)
        for i in range(self._imu_channels):
            t = np.arange(t0, t0 + n, dtype=np.float64)
            wave = np.sin(2.0 * math.pi * 2.0 * t / self._sample_rate + i)
            values[f"acc_{i}"] = tuple(float(x) for x in wave)
        return SampleFrame(
            values=values,
            host_monotonic_ns=time.monotonic_ns(),
            device_counter=counter,
        )

    async def stream(self) -> AsyncIterator[SampleFrame]:
        if not self._connected or self._info is None:
            raise AdapterError("stream() appelé sans connexion")
        try:
            produced = 0
            while self._connected and not self._disconnecting:
                if self._num_frames is not None and produced >= self._num_frames:
                    self._connected = False
                    return
                if (
                    self._disconnect_after_frames is not None
                    and self._emitted >= self._disconnect_after_frames
                ):
                    self._connected = False
                    raise AdapterDisconnected("Déconnexion simulée")
                counter = self._counter
                if self._counter_wrap_at is not None and counter >= self._counter_wrap_at:
                    counter = counter % self._counter_wrap_at
                    self._counter = counter
                frame = self._make_frame(counter)
                self._counter += self._frame_size
                produced += 1
                # fault injection: drop
                if self._rng.random() < self._drop_probability:
                    continue
                self._emitted += 1
                yield frame
                # fault injection: duplicate
                if self._rng.random() < self._duplicate_probability:
                    self._emitted += 1
                    yield frame
                if self._realtime:
                    await asyncio.sleep(self._frame_size / self._sample_rate)
                else:
                    await asyncio.sleep(0)
        except AdapterDisconnected:
            raise
        except AdapterError:
            raise
        except Exception as exc:
            raise AdapterError(f"Erreur flux synthétique: {exc!r}") from exc
        finally:
            self._connected = False

    async def events(self) -> AsyncIterator[AdapterEvent]:
        while True:
            event = await self._events.get()
            if event is None:
                return
            yield event
