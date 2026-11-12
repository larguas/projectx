"""Collecteur : consomme le flux capteur et alimente une file bornée."""

from __future__ import annotations

import asyncio
import logging
import time
from collections.abc import AsyncIterator, Callable
from contextlib import suppress
from dataclasses import replace

from emg_agent.adapters.types import SampleFrame
from emg_agent.collector.events import (
    QualityReport,
    ValidationEvent,
    ValidationEventKind,
    ValidationSeverity,
)

log = logging.getLogger(__name__)

EventCallback = Callable[[ValidationEvent], None]


class Collector:
    """Consomme un flux de trames et les pousse dans une file bornée.

    - Horodate la réception (``host_monotonic_ns``).
    - Contre-pression : si la file est pleine, la trame est **comptée comme
      perdue** et un événement critique est émis (aucune perte silencieuse).
    """

    def __init__(
        self,
        *,
        maxsize: int = 256,
        quality: QualityReport | None = None,
        on_event: EventCallback | None = None,
        device_id: str | None = None,
    ) -> None:
        self.queue: asyncio.Queue[SampleFrame | BaseException | None] = asyncio.Queue(
            maxsize=maxsize
        )
        self.quality = quality or QualityReport()
        self._on_event = on_event
        self._device_id = device_id
        self._overflow_frames = 0
        self._overflow_samples = 0

    @property
    def overflow_frames(self) -> int:
        return self._overflow_frames

    @property
    def overflow_samples(self) -> int:
        return self._overflow_samples

    def _emit(self, event: ValidationEvent) -> None:
        self.quality.record_event(event)
        if self._on_event is not None:
            self._on_event(event)
        # La journalisation ne doit jamais casser la pipeline (ex. handler dont le
        # stream est fermé) : les compteurs de perte sont déjà mis à jour.
        with suppress(Exception):
            log.log(
                logging.CRITICAL
                if event.severity == ValidationSeverity.CRITICAL
                else logging.WARNING,
                "collector.event kind=%s msg=%s dropped=%s",
                event.kind.value,
                event.message,
                event.dropped_samples,
                extra={"event_kind": event.kind.value, "dropped_samples": event.dropped_samples},
            )

    async def _put(self, item: SampleFrame | BaseException | None) -> None:
        """Place un élément en file ; sur débordement de trame, compte et signale."""
        if not isinstance(item, SampleFrame):
            # Sentinel/erreur : on veut garantir la livraison (arrêt propre).
            await self.queue.put(item)
            return
        try:
            self.queue.put_nowait(item)
        except asyncio.QueueFull:
            dropped = sum(len(v) for v in item.values.values())
            self._overflow_frames += 1
            self._overflow_samples += dropped
            event = ValidationEvent(
                kind=ValidationEventKind.QUEUE_OVERFLOW,
                severity=ValidationSeverity.CRITICAL,
                message="file collecteur saturée : trame perdue",
                device_id=self._device_id,
                dropped_samples=dropped,
                detail={"overflow_frames": self._overflow_frames},
            )
            self._emit(event)

    async def run(self, stream: AsyncIterator[SampleFrame]) -> None:
        """Consomme ``stream`` jusqu'à épuisement, erreur ou annulation."""
        try:
            async for frame in stream:
                stamped = replace(frame, host_monotonic_ns=time.monotonic_ns())
                sample_count = sum(len(v) for v in stamped.values.values())
                self.quality.inc_frames(sample_count)
                await self._put(stamped)
        except asyncio.CancelledError:
            raise
        except BaseException as exc:
            await self._put(exc)
            return
        else:
            await self._put(None)
