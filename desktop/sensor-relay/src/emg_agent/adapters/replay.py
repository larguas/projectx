"""Adaptateur de rejeu (replay) depuis des données enregistrées ou générées."""

from __future__ import annotations

import asyncio
import csv
import random
import time
from collections.abc import AsyncIterator, Sequence
from dataclasses import dataclass
from pathlib import Path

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


@dataclass(slots=True)
class ReplayFaults:
    """Options d'injection de fautes déterministes."""

    seed: int = 0
    drop_probability: float = 0.0
    duplicate_probability: float = 0.0
    reorder_probability: float = 0.0
    reorder_window: int = 3
    jitter_max_s: float = 0.0
    disconnect_after_frames: int | None = None
    counter_restart_after_frames: int | None = None
    counter_wrap_at: int | None = None


class ReplayAdapter(SensorAdapter):
    """Rejoue un flux de trames à partir d'un fichier npz/CSV ou de données."""

    name = "replay"

    def __init__(
        self,
        *,
        path: str | Path | None = None,
        frames: Sequence[SampleFrame] | None = None,
        channel_ids: Sequence[str] | None = None,
        sample_rate: float = 500.0,
        frame_size: int = 50,
        realtime: bool = False,
        speed: float = 1.0,
        faults: ReplayFaults | None = None,
        descriptor_id: str = "replay-001",
        descriptor_name: str = "Capteur replay",
        num_frames: int | None = None,
    ) -> None:
        self._path = Path(path) if path is not None else None
        self._provided_frames = list(frames) if frames is not None else None
        self._channel_ids = list(channel_ids) if channel_ids else ["emg_0"]
        self._sample_rate = sample_rate
        self._frame_size = frame_size
        self._realtime = realtime
        self._speed = speed
        self._faults = faults or ReplayFaults()
        self._descriptor = SensorDescriptor(
            identifier=descriptor_id, name=descriptor_name, transport=ConnectionType.OTHER
        )
        self._num_frames = num_frames
        self._info: SensorInfo | None = None
        self._connected = False
        self._disconnecting = False
        self._events: asyncio.Queue[AdapterEvent | None] = asyncio.Queue()
        self._rng = random.Random(self._faults.seed)
        self._loaded: list[SampleFrame] = []

    async def discover(self) -> list[SensorDescriptor]:
        return [self._descriptor]

    def _load(self) -> list[SampleFrame]:
        if self._provided_frames is not None:
            return list(self._provided_frames)
        if self._path is None:
            # generate default deterministic frames
            rng = np.random.default_rng(0)
            out: list[SampleFrame] = []
            total = self._num_frames if self._num_frames is not None else 20
            counter = 0
            for _ in range(total):
                values = {
                    cid: tuple(float(x) for x in rng.normal(0.0, 5.0, size=self._frame_size))
                    for cid in self._channel_ids
                }
                out.append(
                    SampleFrame(
                        values=values,
                        host_monotonic_ns=time.monotonic_ns(),
                        device_counter=counter,
                    )
                )
                counter += self._frame_size
            return out
        suffix = self._path.suffix.lower()
        if suffix == ".npz":
            data = np.load(self._path)
            # expect arrays per channel or 'samples' shaped (channels, samples)
            if "samples" in data:
                arr = np.asarray(data["samples"])
                if arr.ndim == 1:
                    arr = arr[np.newaxis, :]
                channel_ids = self._channel_ids[: arr.shape[0]]
            else:
                keys = [k for k in data.files if not k.startswith("_")]
                channel_ids = keys or self._channel_ids
                arr = np.stack([np.asarray(data[k]) for k in channel_ids], axis=0)
            total = arr.shape[1]
            out = []
            counter = 0
            for start in range(0, total, self._frame_size):
                end = min(start + self._frame_size, total)
                values = {
                    cid: tuple(float(x) for x in arr[i, start:end])
                    for i, cid in enumerate(channel_ids)
                }
                out.append(
                    SampleFrame(
                        values=values,
                        host_monotonic_ns=time.monotonic_ns(),
                        device_counter=counter,
                    )
                )
                counter += end - start
            return out
        if suffix == ".csv":
            rows: list[list[float]] = []
            with self._path.open(newline="", encoding="utf-8") as f:
                reader = csv.reader(f)
                header = next(reader, None)
                if header and all(
                    h.replace(".", "", 1).replace("-", "", 1).isdigit() for h in header
                ):
                    rows.append([float(x) for x in header])
                for row in reader:
                    if not row:
                        continue
                    rows.append([float(x) for x in row])
            if not rows:
                return []
            arr = np.asarray(rows, dtype=float)
            if arr.ndim == 1:
                arr = arr[:, np.newaxis]
            channel_ids = self._channel_ids[: arr.shape[1]]
            out = []
            counter = 0
            total = arr.shape[0]
            for start in range(0, total, self._frame_size):
                end = min(start + self._frame_size, total)
                values = {
                    cid: tuple(float(x) for x in arr[start:end, i])
                    for i, cid in enumerate(channel_ids)
                }
                out.append(
                    SampleFrame(
                        values=values,
                        host_monotonic_ns=time.monotonic_ns(),
                        device_counter=counter,
                    )
                )
                counter += end - start
            return out
        raise AdapterError(f"Format de fichier replay non supporté: {self._path}")

    async def connect(self, descriptor: SensorDescriptor) -> SensorInfo:
        if descriptor.identifier != self._descriptor.identifier:
            raise AdapterError(f"Capteur inconnu: {descriptor.identifier}")
        self._loaded = self._load()
        if self._num_frames is not None:
            self._loaded = self._loaded[: self._num_frames]
        # infer channels
        if self._loaded:
            first = self._loaded[0]
            channel_ids = list(first.values.keys())
        else:
            channel_ids = list(self._channel_ids)
        channels = tuple(
            ChannelSpec(
                id=cid,
                data_type=DataType.EMG_RAW,
                units="uV",
                sample_rate=self._sample_rate,
            )
            for cid in channel_ids
        )
        self._info = SensorInfo(
            model_code="replay",
            serial_number=None,
            firmware=None,
            channels=channels,
        )
        self._connected = True
        self._disconnecting = False
        self._events = asyncio.Queue()
        self._rng = random.Random(self._faults.seed)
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

    def _apply_counter_faults(self, idx: int, frame: SampleFrame) -> SampleFrame:
        faults = self._faults
        counter = frame.device_counter
        if counter is None:
            return frame
        if faults.counter_wrap_at is not None and counter >= faults.counter_wrap_at:
            counter = counter % faults.counter_wrap_at
        if (
            faults.counter_restart_after_frames is not None
            and idx >= faults.counter_restart_after_frames
        ):
            # restart from 0 relative to restart point
            base = self._loaded[faults.counter_restart_after_frames].device_counter or 0
            counter = (counter - base) if counter >= base else counter
        if counter == frame.device_counter:
            return frame
        return SampleFrame(
            values=frame.values,
            host_monotonic_ns=frame.host_monotonic_ns,
            device_counter=counter,
            device_timestamp=frame.device_timestamp,
        )

    async def stream(self) -> AsyncIterator[SampleFrame]:
        if not self._connected or self._info is None:
            raise AdapterError("stream() appelé sans connexion")
        faults = self._faults
        rng = random.Random(faults.seed)
        try:
            i = 0
            reorder_buf: list[tuple[int, SampleFrame]] = []
            while i < len(self._loaded) and self._connected and not self._disconnecting:
                if (
                    faults.disconnect_after_frames is not None
                    and i >= faults.disconnect_after_frames
                ):
                    self._connected = False
                    raise AdapterDisconnected("Déconnexion simulée (replay)")
                frame = self._apply_counter_faults(i, self._loaded[i])
                i += 1

                # drop
                if rng.random() < faults.drop_probability:
                    continue

                # reorder: buffer and flush out of order
                if faults.reorder_probability > 0 and rng.random() < faults.reorder_probability:
                    reorder_buf.append((i, frame))
                    if len(reorder_buf) >= faults.reorder_window:
                        rng.shuffle(reorder_buf)
                        for _, f in reorder_buf:
                            yield f
                        reorder_buf.clear()
                    continue

                if faults.jitter_max_s > 0 and self._realtime:
                    await asyncio.sleep(rng.random() * faults.jitter_max_s)

                yield frame
                # duplicate
                if rng.random() < faults.duplicate_probability:
                    yield frame

                if self._realtime:
                    interval = (self._frame_size / self._sample_rate) / max(self._speed, 0.001)
                    await asyncio.sleep(interval)
                else:
                    await asyncio.sleep(0)

                # flush occasional buffer if any
                if reorder_buf and rng.random() < 0.5:
                    for _, f in reorder_buf:
                        yield f
                    reorder_buf.clear()
            for _, f in reorder_buf:
                yield f
            self._connected = False
        except AdapterDisconnected:
            raise
        except AdapterError:
            raise
        except Exception as exc:
            raise AdapterError(f"Erreur flux replay: {exc!r}") from exc
        finally:
            self._connected = False

    async def events(self) -> AsyncIterator[AdapterEvent]:
        while True:
            event = await self._events.get()
            if event is None:
                return
            yield event
