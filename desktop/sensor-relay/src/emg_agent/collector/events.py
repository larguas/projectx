"""Événements de validation et rapport de qualité en direct (P04)."""

from __future__ import annotations

import threading
import time
from dataclasses import dataclass, field
from enum import StrEnum
from typing import Any


class ValidationEventKind(StrEnum):
    """Types d'événements produits par le validateur/collecteur."""

    COUNTER_GAP = "counter_gap"
    COUNTER_DUPLICATE = "counter_duplicate"
    COUNTER_OUT_OF_ORDER = "counter_out_of_order"
    COUNTER_WRAP = "counter_wrap"
    TIME_GAP = "time_gap"
    NAN_INF = "nan_inf"
    SATURATION = "saturation"
    FLAT_SIGNAL = "flat_signal"
    FREQUENCY_MISMATCH = "frequency_mismatch"
    QUEUE_OVERFLOW = "queue_overflow"


class ValidationSeverity(StrEnum):
    INFO = "info"
    WARNING = "warning"
    CRITICAL = "critical"


@dataclass(frozen=True, slots=True)
class ValidationEvent:
    """Événement de validation/collecte, journalisable sans échantillons."""

    kind: ValidationEventKind
    severity: ValidationSeverity
    message: str
    device_id: str | None = None
    channel_id: str | None = None
    dropped_samples: int = 0
    timestamp_monotonic: float = field(default_factory=time.monotonic)
    detail: dict[str, Any] = field(default_factory=dict)


@dataclass(slots=True)
class ChannelQuality:
    saturated: bool = False
    flat: bool = False
    noise_estimate: float | None = None
    saturation_ratio: float = 0.0


@dataclass
class QualityReport:
    """Rapport de qualité consultable en direct (thread-safe)."""

    def __init__(self) -> None:
        self._lock = threading.Lock()
        self.frames_received: int = 0
        self.blocks_produced: int = 0
        self.samples_received: int = 0
        self.samples_emitted: int = 0
        self.dropped_samples_by_cause: dict[str, int] = {}
        self.events: list[ValidationEvent] = []
        self.channels: dict[str, ChannelQuality] = {}
        self.measured_frequency_hz: float | None = None
        self.declared_frequency_hz: float | None = None

    def record_event(self, event: ValidationEvent) -> None:
        with self._lock:
            self.events.append(event)
            if event.dropped_samples:
                cause = event.kind.value
                self.dropped_samples_by_cause[cause] = (
                    self.dropped_samples_by_cause.get(cause, 0) + event.dropped_samples
                )

    def add_dropped(self, cause: str, count: int) -> None:
        if count <= 0:
            return
        with self._lock:
            self.dropped_samples_by_cause[cause] = (
                self.dropped_samples_by_cause.get(cause, 0) + count
            )

    def inc_frames(self, samples: int = 0) -> None:
        with self._lock:
            self.frames_received += 1
            self.samples_received += samples

    def inc_blocks(self, samples: int = 0) -> None:
        with self._lock:
            self.blocks_produced += 1
            self.samples_emitted += samples

    def set_channel(self, channel_id: str, quality: ChannelQuality) -> None:
        with self._lock:
            self.channels[channel_id] = quality

    def set_frequency(self, measured: float | None, declared: float | None) -> None:
        with self._lock:
            self.measured_frequency_hz = measured
            self.declared_frequency_hz = declared

    @property
    def dropped_samples_total(self) -> int:
        with self._lock:
            return sum(self.dropped_samples_by_cause.values())

    @property
    def loss_ratio(self) -> float:
        with self._lock:
            total = self.samples_received + sum(self.dropped_samples_by_cause.values())
            if total <= 0:
                return 0.0
            dropped = sum(self.dropped_samples_by_cause.values())
            return dropped / total

    def snapshot(self) -> dict[str, Any]:
        with self._lock:
            return {
                "frames_received": self.frames_received,
                "blocks_produced": self.blocks_produced,
                "samples_received": self.samples_received,
                "samples_emitted": self.samples_emitted,
                "dropped_samples_total": sum(self.dropped_samples_by_cause.values()),
                "dropped_samples_by_cause": dict(self.dropped_samples_by_cause),
                "loss_ratio": (
                    (sum(self.dropped_samples_by_cause.values()) / total)
                    if (
                        total := self.samples_received + sum(self.dropped_samples_by_cause.values())
                    )
                    > 0
                    else 0.0
                ),
                "measured_frequency_hz": self.measured_frequency_hz,
                "declared_frequency_hz": self.declared_frequency_hz,
                "channels": {
                    cid: {
                        "saturated": q.saturated,
                        "flat": q.flat,
                        "noise_estimate": q.noise_estimate,
                        "saturation_ratio": q.saturation_ratio,
                    }
                    for cid, q in self.channels.items()
                },
                "events_count": len(self.events),
            }
