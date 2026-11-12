"""Device Manager : registre d'adaptateurs, scan, connexion et reconnexion."""

from __future__ import annotations

import asyncio
import contextlib
import time
from collections.abc import AsyncIterator, Awaitable, Callable
from dataclasses import dataclass, field
from typing import Any, TypeVar

from emg_agent.adapters.base import (
    AdapterDisconnected,
    AdapterError,
    AdapterNotFound,
    SensorAdapter,
)
from emg_agent.adapters.types import (
    AdapterEvent,
    AdapterEventKind,
    SampleFrame,
    SensorDescriptor,
    SensorInfo,
)

SleepFunc = Callable[[float], Awaitable[None]]
MonotonicFunc = Callable[[], float]


@dataclass(slots=True)
class _ConnectionState:
    adapter: SensorAdapter
    descriptor: SensorDescriptor
    auto_reconnect: bool = True
    info: SensorInfo | None = None
    connected: bool = False
    reconnecting: bool = False
    stop_requested: bool = False
    task: asyncio.Task[None] | None = None
    frames: asyncio.Queue[SampleFrame | Exception | None] = field(
        default_factory=lambda: asyncio.Queue(maxsize=256)
    )
    events: asyncio.Queue[AdapterEvent | None] = field(
        default_factory=lambda: asyncio.Queue(maxsize=64)
    )
    last_attempt: int = 0


class ManagedConnection:
    """Flux d'une connexion gérée (reconnexion transparente)."""

    def __init__(self, state: _ConnectionState) -> None:
        self._state = state

    @property
    def descriptor(self) -> SensorDescriptor:
        return self._state.descriptor

    @property
    def info(self) -> SensorInfo | None:
        return self._state.info

    @property
    def connected(self) -> bool:
        return self._state.connected

    async def frames(self) -> AsyncIterator[SampleFrame]:
        while True:
            item = await self._state.frames.get()
            if item is None:
                return
            if isinstance(item, Exception):
                raise item
            yield item

    async def events(self) -> AsyncIterator[AdapterEvent]:
        while True:
            item = await self._state.events.get()
            if item is None:
                return
            yield item


class DeviceManager:
    """Gestionnaire de capteurs et de connexions."""

    def __init__(
        self,
        *,
        sleep: SleepFunc = asyncio.sleep,
        monotonic: MonotonicFunc = time.monotonic,
        base_backoff: float = 0.5,
        max_backoff: float = 10.0,
        backoff_factor: float = 2.0,
    ) -> None:
        self._adapters: list[SensorAdapter] = []
        self._descriptor_owner: dict[str, SensorAdapter] = {}
        self._connections: dict[str, _ConnectionState] = {}
        self._sleep = sleep
        self._monotonic = monotonic
        self._base_backoff = base_backoff
        self._max_backoff = max_backoff
        self._backoff_factor = backoff_factor

    def register(self, adapter: SensorAdapter) -> None:
        self._adapters.append(adapter)

    @property
    def adapters(self) -> list[SensorAdapter]:
        return list(self._adapters)

    def list_connections(self) -> list[ManagedConnection]:
        """Connexions capteur actives (vue immédiate, P09)."""
        return [ManagedConnection(state) for state in self._connections.values()]

    async def scan(self) -> list[SensorDescriptor]:
        results: list[SensorDescriptor] = []
        for adapter in self._adapters:
            descriptors = await adapter.discover()
            for descriptor in descriptors:
                self._descriptor_owner[descriptor.identifier] = adapter
                results.append(descriptor)
        return results

    def _owner(self, descriptor: SensorDescriptor) -> SensorAdapter:
        owner = self._descriptor_owner.get(descriptor.identifier)
        if owner is not None:
            return owner
        if len(self._adapters) == 1:
            return self._adapters[0]
        for adapter in self._adapters:
            if adapter.name == descriptor.transport.value:
                return adapter
        raise AdapterNotFound(f"Aucun adaptateur pour {descriptor.identifier!r}")

    async def connect(
        self, descriptor: SensorDescriptor, *, auto_reconnect: bool = True
    ) -> ManagedConnection:
        adapter = self._owner(descriptor)
        state = _ConnectionState(
            adapter=adapter, descriptor=descriptor, auto_reconnect=auto_reconnect
        )
        self._connections[descriptor.identifier] = state
        info = await adapter.connect(descriptor)
        state.info = info
        state.connected = True
        await state.events.put(
            AdapterEvent(kind=AdapterEventKind.CONNECTED, descriptor=descriptor, info=info)
        )
        state.task = asyncio.create_task(self._run_connection(state))
        return ManagedConnection(state)

    async def disconnect(self, identifier: str) -> None:
        state = self._connections.get(identifier)
        if state is None:
            return
        state.stop_requested = True
        if state.task is not None:
            state.task.cancel()
            with contextlib.suppress(asyncio.CancelledError):
                await state.task
        with contextlib.suppress(Exception):
            await state.adapter.disconnect()
        state.connected = False
        await _put_nonblocking(state.events, None)
        await _put_nonblocking(state.frames, None)
        self._connections.pop(identifier, None)

    async def close(self) -> None:
        for identifier in list(self._connections):
            await self.disconnect(identifier)

    async def _run_connection(self, state: _ConnectionState) -> None:
        try:
            await self._pump_stream(state)
        except asyncio.CancelledError:
            raise
        finally:
            if not bool(state.stop_requested):
                await _put_nonblocking(state.events, None)
                await _put_nonblocking(state.frames, None)

    async def _pump_stream(self, state: _ConnectionState) -> None:
        while not bool(state.stop_requested):
            try:
                stopped = state.stop_requested
                async for frame in state.adapter.stream():
                    if bool(state.stop_requested):
                        stopped = True
                        break
                    await state.frames.put(frame)
                if stopped or bool(state.stop_requested):
                    return
                # Stream ended cleanly (déconnexion propre).
                state.connected = False
                await state.events.put(
                    AdapterEvent(
                        kind=AdapterEventKind.DISCONNECTED,
                        descriptor=state.descriptor,
                        info=state.info,
                    )
                )
                return
            except AdapterDisconnected as exc:
                state.connected = False
                await state.events.put(
                    AdapterEvent(
                        kind=AdapterEventKind.DISCONNECTED,
                        descriptor=state.descriptor,
                        info=state.info,
                        error=str(exc),
                    )
                )
                if state.stop_requested or not state.auto_reconnect:
                    return
                if not await self._reconnect_loop(state):
                    return
            except AdapterError as exc:
                state.connected = False
                await state.events.put(
                    AdapterEvent(
                        kind=AdapterEventKind.ERROR,
                        descriptor=state.descriptor,
                        info=state.info,
                        error=str(exc),
                    )
                )
                await state.frames.put(exc)
                return
            except asyncio.CancelledError:
                raise
            except Exception as exc:  # pragma: no cover - defensive
                state.connected = False
                wrapped = AdapterError(f"Erreur adaptateur non typée: {exc!r}")
                await state.events.put(
                    AdapterEvent(
                        kind=AdapterEventKind.ERROR,
                        descriptor=state.descriptor,
                        info=state.info,
                        error=str(wrapped),
                    )
                )
                await state.frames.put(wrapped)
                return

    async def _reconnect_loop(self, state: _ConnectionState) -> bool:
        """Retourne True si reconnecté, False si abandon/arrêt."""
        if state.stop_requested or not state.auto_reconnect:
            return False
        attempt = 0
        state.reconnecting = True
        result = False
        try:
            while not bool(state.stop_requested):
                attempt += 1
                state.last_attempt = attempt
                delay = min(
                    self._max_backoff,
                    self._base_backoff * (self._backoff_factor ** (attempt - 1)),
                )
                await state.events.put(
                    AdapterEvent(
                        kind=AdapterEventKind.RECONNECTING,
                        descriptor=state.descriptor,
                        info=state.info,
                        attempt=attempt,
                        detail=f"retry_in={delay}",
                    )
                )
                await self._sleep(delay)
                if bool(state.stop_requested):
                    return False
                try:
                    info = await state.adapter.connect(state.descriptor)
                    state.info = info
                    state.connected = True
                    await state.events.put(
                        AdapterEvent(
                            kind=AdapterEventKind.CONNECTED,
                            descriptor=state.descriptor,
                            info=info,
                            attempt=attempt,
                        )
                    )
                    result = True
                    break
                except AdapterError as exc:
                    await state.events.put(
                        AdapterEvent(
                            kind=AdapterEventKind.ERROR,
                            descriptor=state.descriptor,
                            info=state.info,
                            error=str(exc),
                            attempt=attempt,
                        )
                    )
                except asyncio.CancelledError:
                    raise
                except Exception as exc:  # pragma: no cover
                    await state.events.put(
                        AdapterEvent(
                            kind=AdapterEventKind.ERROR,
                            descriptor=state.descriptor,
                            info=state.info,
                            error=str(AdapterError(repr(exc))),
                            attempt=attempt,
                        )
                    )
        finally:
            state.reconnecting = False
        return result


_T = TypeVar("_T")


async def _put_nonblocking(queue: asyncio.Queue[Any], item: Any) -> None:
    try:
        queue.put_nowait(item)
    except asyncio.QueueFull:
        with contextlib.suppress(asyncio.QueueEmpty):
            queue.get_nowait()
        with contextlib.suppress(asyncio.QueueFull):
            queue.put_nowait(item)
