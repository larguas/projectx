"""Pipeline d'acquisition P04 : collector -> validator -> buffer -> formatter -> sink."""

from __future__ import annotations

import asyncio
import contextlib
import logging
from collections.abc import AsyncIterator, Callable
from dataclasses import dataclass

from emg_agent.adapters.types import SampleFrame, SensorInfo
from emg_agent.buffer.buffer import SignalBuffer
from emg_agent.buffer.formatter import Formatter
from emg_agent.buffer.sink import BlockSink
from emg_agent.collector.collector import Collector
from emg_agent.collector.events import QualityReport, ValidationEvent
from emg_agent.collector.validator import Validator
from emg_agent.protocol.models import ConnectionType
from emg_agent.protocol.sequence import InMemorySequenceStore, SequenceCounter, SequenceStore

log = logging.getLogger(__name__)


@dataclass
class PipelineConfig:
    session_id: str
    device_id: str
    sensor_info: SensorInfo
    connection_type: ConnectionType | None = None
    block_duration_ms: int = 200
    max_block_samples: int | None = None
    collector_maxsize: int = 256
    declared_sample_rate: float | None = None
    counter_modulo: int | None = None
    saturation_threshold: float | None = None
    sequence_store: SequenceStore | None = None


class RecordingPipeline:
    """Assemble et exécute la chaîne P04 jusqu'à un BlockSink."""

    def __init__(
        self,
        config: PipelineConfig,
        sink: BlockSink,
        *,
        on_event: Callable[[ValidationEvent], None] | None = None,
    ) -> None:
        self.config = config
        self.sink = sink
        self.quality = QualityReport()
        self._on_event = on_event
        self._collector = Collector(
            maxsize=config.collector_maxsize,
            quality=self.quality,
            on_event=on_event,
            device_id=config.device_id,
        )
        self._validator = Validator(
            declared_sample_rate=config.declared_sample_rate,
            counter_modulo=config.counter_modulo,
            saturation_threshold=config.saturation_threshold,
            quality=self.quality,
            on_event=on_event,
            device_id=config.device_id,
        )
        store = config.sequence_store or InMemorySequenceStore()
        self._sequence = SequenceCounter(store)
        self._buffer = SignalBuffer(
            session_id=config.session_id,
            device_id=config.device_id,
            sensor_info=config.sensor_info,
            connection_type=config.connection_type,
            block_duration_ms=config.block_duration_ms,
            max_block_samples=config.max_block_samples,
            quality=self.quality,
        )
        self._formatter = Formatter(
            sequence=self._sequence,
            sensor_info=config.sensor_info,
            quality=self.quality,
        )
        self._task: asyncio.Task[None] | None = None
        self._started = False
        self._stopping = False

    @property
    def buffer(self) -> SignalBuffer:
        """Signal Buffer (accès à l'horloge d'acquisition — marqueurs P08)."""
        return self._buffer

    async def _queue_iter(self) -> AsyncIterator[SampleFrame]:
        while True:
            item = await self._collector.queue.get()
            if item is None:
                return
            if isinstance(item, BaseException):
                raise item
            yield item

    async def _consume(self) -> None:
        try:
            async for frame, dropped_before, gap in self._validator.run(self._queue_iter()):
                segments = self._buffer.push(frame, dropped_before=dropped_before, gap=gap)
                for seg in segments:
                    block = self._formatter.format(seg)
                    await self.sink.write(block)
        finally:
            # vidage final
            for seg in self._buffer.flush():
                block = self._formatter.format(seg)
                await self.sink.write(block)

    async def start(self, stream: AsyncIterator[SampleFrame]) -> None:
        """Démarre le pipeline sur un flux source."""
        if self._started:
            raise RuntimeError("Pipeline déjà démarré")
        self._started = True
        self._stopping = False

        async def run_all() -> None:
            collector_task = asyncio.create_task(self._collector.run(stream))
            try:
                await self._consume()
            finally:
                # s'assurer que le collecteur se termine
                if not collector_task.done():
                    collector_task.cancel()
                    with contextlib.suppress(asyncio.CancelledError, Exception):
                        await collector_task
                else:
                    with contextlib.suppress(Exception):
                        await collector_task

        self._task = asyncio.create_task(run_all())

    async def stop(self) -> None:
        """Arrête le pipeline et attend le vidage."""
        self._stopping = True
        if self._task is None:
            return
        try:
            await self._task
        finally:
            self._task = None

    async def run(self, stream: AsyncIterator[SampleFrame]) -> None:
        """Exécution de bout en bout (start puis attente fin du flux)."""
        await self.start(stream)
        await self.stop()
