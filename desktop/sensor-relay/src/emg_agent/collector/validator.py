"""Validateur léger en continu : pertes, qualité, fréquence."""

from __future__ import annotations

import collections
import time
from collections.abc import AsyncIterator, Callable
from dataclasses import dataclass, field

import numpy as np

from emg_agent.adapters.types import SampleFrame
from emg_agent.collector.events import (
    ChannelQuality,
    QualityReport,
    ValidationEvent,
    ValidationEventKind,
    ValidationSeverity,
)

EventCallback = Callable[[ValidationEvent], None]


@dataclass(slots=True)
class ChannelRuntime:
    last_counter: int | None = None
    initialized: bool = False
    # sliding window of (monotonic_s, sample_count)
    freq_window: collections.deque[tuple[float, int]] = field(default_factory=collections.deque)


class Validator:
    """Contrôles légers trame par trame.

    Détecte trous/doublons/désordre/bouclage de compteur, NaN/infini,
    saturation, signal plat, et fréquence réelle vs déclarée.
    """

    def __init__(
        self,
        *,
        declared_sample_rate: float | None = None,
        counter_modulo: int | None = None,
        gap_time_factor: float = 2.0,
        saturation_threshold: float | None = None,
        flatline_std_threshold: float = 1e-9,
        frequency_window_s: float = 5.0,
        frequency_tolerance: float = 0.2,
        quality: QualityReport | None = None,
        on_event: EventCallback | None = None,
        device_id: str | None = None,
    ) -> None:
        self.declared_sample_rate = declared_sample_rate
        self.counter_modulo = counter_modulo
        self.gap_time_factor = gap_time_factor
        self.saturation_threshold = saturation_threshold
        self.flatline_std_threshold = flatline_std_threshold
        self.frequency_window_s = frequency_window_s
        self.frequency_tolerance = frequency_tolerance
        self.quality = quality or QualityReport()
        self._on_event = on_event
        self._device_id = device_id
        self._channels: dict[str, ChannelRuntime] = {}
        self._global_freq_window: collections.deque[tuple[float, int]] = collections.deque()
        self._last_frame_time: float | None = None
        self._expected_frame_samples: int | None = None

    def _emit(self, event: ValidationEvent) -> None:
        self.quality.record_event(event)
        if self._on_event is not None:
            self._on_event(event)

    def _ch(self, channel_id: str) -> ChannelRuntime:
        rt = self._channels.get(channel_id)
        if rt is None:
            rt = ChannelRuntime()
            self._channels[channel_id] = rt
        return rt

    def _frame_sample_count(self, frame: SampleFrame) -> int:
        if not frame.values:
            return 0
        # assume all channels same length
        return len(next(iter(frame.values.values())))

    def _detect_counter_issues(self, frame: SampleFrame) -> list[ValidationEvent]:
        events: list[ValidationEvent] = []
        if frame.device_counter is None:
            # no counter: detect gaps by time if possible
            return self._detect_time_gaps(frame)
        n = self._frame_sample_count(frame)
        if n <= 0:
            return events
        # use first channel runtime as reference for counter sequence
        ref = self._ch("__counter__")
        current = frame.device_counter
        if not ref.initialized:
            ref.last_counter = current
            ref.initialized = True
            return events
        assert ref.last_counter is not None
        prev = ref.last_counter
        expected = prev + (self._expected_frame_samples or n)
        self._expected_frame_samples = n

        if self.counter_modulo is not None:
            # wrap-aware diff
            mod = self.counter_modulo
            if current < prev:
                # possible wrap
                forward = (mod - prev) + current
                if 0 <= forward <= n * 4:
                    events.append(
                        ValidationEvent(
                            kind=ValidationEventKind.COUNTER_WRAP,
                            severity=ValidationSeverity.INFO,
                            message="bouclage de compteur détecté",
                            device_id=self._device_id,
                            detail={"prev": prev, "current": current, "modulo": mod},
                        )
                    )
                    expected = (prev + n) % mod
                else:
                    # out of order / duplicate in wrap context
                    if current == prev:
                        events.append(
                            ValidationEvent(
                                kind=ValidationEventKind.COUNTER_DUPLICATE,
                                severity=ValidationSeverity.WARNING,
                                message="trame dupliquée (compteur identique)",
                                device_id=self._device_id,
                            )
                        )
                    else:
                        events.append(
                            ValidationEvent(
                                kind=ValidationEventKind.COUNTER_OUT_OF_ORDER,
                                severity=ValidationSeverity.WARNING,
                                message="désordre de compteur",
                                device_id=self._device_id,
                                detail={"prev": prev, "current": current},
                            )
                        )
                    ref.last_counter = current
                    return events
            if current == prev:
                events.append(
                    ValidationEvent(
                        kind=ValidationEventKind.COUNTER_DUPLICATE,
                        severity=ValidationSeverity.WARNING,
                        message="trame dupliquée (compteur identique)",
                        device_id=self._device_id,
                    )
                )
                return events
            if current < expected and current != prev:
                events.append(
                    ValidationEvent(
                        kind=ValidationEventKind.COUNTER_OUT_OF_ORDER,
                        severity=ValidationSeverity.WARNING,
                        message="désordre de compteur",
                        device_id=self._device_id,
                        detail={"prev": prev, "current": current, "expected": expected},
                    )
                )
                ref.last_counter = current
                return events
            if current > expected:
                gap = current - expected
                events.append(
                    ValidationEvent(
                        kind=ValidationEventKind.COUNTER_GAP,
                        severity=ValidationSeverity.WARNING,
                        message=f"perte détectée (compteur): {gap} échantillons",
                        device_id=self._device_id,
                        dropped_samples=gap,
                        detail={"prev": prev, "current": current, "expected": expected},
                    )
                )
        else:
            if current == prev:
                events.append(
                    ValidationEvent(
                        kind=ValidationEventKind.COUNTER_DUPLICATE,
                        severity=ValidationSeverity.WARNING,
                        message="trame dupliquée (compteur identique)",
                        device_id=self._device_id,
                    )
                )
                return events
            if current < prev:
                events.append(
                    ValidationEvent(
                        kind=ValidationEventKind.COUNTER_OUT_OF_ORDER,
                        severity=ValidationSeverity.WARNING,
                        message="désordre de compteur",
                        device_id=self._device_id,
                        detail={"prev": prev, "current": current},
                    )
                )
                ref.last_counter = current
                return events
            if current > expected:
                gap = current - expected
                events.append(
                    ValidationEvent(
                        kind=ValidationEventKind.COUNTER_GAP,
                        severity=ValidationSeverity.WARNING,
                        message=f"perte détectée (compteur): {gap} échantillons",
                        device_id=self._device_id,
                        dropped_samples=gap,
                        detail={"prev": prev, "current": current, "expected": expected},
                    )
                )
            elif current < expected:
                # overlap/out-of-order small
                events.append(
                    ValidationEvent(
                        kind=ValidationEventKind.COUNTER_OUT_OF_ORDER,
                        severity=ValidationSeverity.WARNING,
                        message="désordre/chevauchement de compteur",
                        device_id=self._device_id,
                        detail={"prev": prev, "current": current, "expected": expected},
                    )
                )
        ref.last_counter = current
        return events

    def _detect_time_gaps(self, frame: SampleFrame) -> list[ValidationEvent]:
        events: list[ValidationEvent] = []
        now = time.monotonic()
        n = self._frame_sample_count(frame)
        if self.declared_sample_rate and self._last_frame_time is not None and n > 0:
            dt = now - self._last_frame_time
            expected_dt = n / self.declared_sample_rate
            if dt > expected_dt * self.gap_time_factor:
                # estimate missing samples
                missed = max(0, round((dt - expected_dt) * self.declared_sample_rate))
                if missed > 0:
                    events.append(
                        ValidationEvent(
                            kind=ValidationEventKind.TIME_GAP,
                            severity=ValidationSeverity.WARNING,
                            message=f"perte détectée (temps): ~{missed} échantillons",
                            device_id=self._device_id,
                            dropped_samples=missed,
                            detail={"dt": dt, "expected_dt": expected_dt},
                        )
                    )
        self._last_frame_time = now
        return events

    def _check_signal_quality(self, frame: SampleFrame) -> list[ValidationEvent]:
        events: list[ValidationEvent] = []
        for cid, values in frame.values.items():
            arr = np.asarray(values, dtype=float)
            q = self.quality.channels.get(cid, ChannelQuality())
            # NaN/Inf
            if not np.all(np.isfinite(arr)):
                bad = int(arr.size - np.count_nonzero(np.isfinite(arr)))
                events.append(
                    ValidationEvent(
                        kind=ValidationEventKind.NAN_INF,
                        severity=ValidationSeverity.WARNING,
                        message=f"valeurs NaN/Inf détectées ({bad})",
                        device_id=self._device_id,
                        channel_id=cid,
                        detail={"count": bad},
                    )
                )
                finite = arr[np.isfinite(arr)]
                arr_for_stats = finite if finite.size else np.array([0.0])
            else:
                arr_for_stats = arr
            # saturation
            if self.saturation_threshold is not None and arr_for_stats.size:
                sat = np.abs(arr_for_stats) >= self.saturation_threshold
                ratio = float(np.mean(sat))
                q.saturation_ratio = ratio
                if ratio > 0.0:
                    q.saturated = True
                    events.append(
                        ValidationEvent(
                            kind=ValidationEventKind.SATURATION,
                            severity=ValidationSeverity.WARNING,
                            message=f"saturation détectée ({ratio:.1%})",
                            device_id=self._device_id,
                            channel_id=cid,
                            detail={"ratio": ratio},
                        )
                    )
                else:
                    q.saturated = False
            # flat signal
            if arr_for_stats.size >= 2:
                std = float(np.std(arr_for_stats))
                q.noise_estimate = std
                q.flat = std <= self.flatline_std_threshold
                if q.flat:
                    events.append(
                        ValidationEvent(
                            kind=ValidationEventKind.FLAT_SIGNAL,
                            severity=ValidationSeverity.WARNING,
                            message="signal plat détecté",
                            device_id=self._device_id,
                            channel_id=cid,
                            detail={"std": std},
                        )
                    )
            self.quality.set_channel(cid, q)
        return events

    def _update_frequency(self, frame: SampleFrame) -> list[ValidationEvent]:
        events: list[ValidationEvent] = []
        n = self._frame_sample_count(frame)
        now = time.monotonic()
        self._global_freq_window.append((now, n))
        cutoff = now - self.frequency_window_s
        while self._global_freq_window and self._global_freq_window[0][0] < cutoff:
            self._global_freq_window.popleft()
        if len(self._global_freq_window) >= 2:
            duration = self._global_freq_window[-1][0] - self._global_freq_window[0][0]
            if duration > 0:
                total = sum(c for _, c in self._global_freq_window)
                measured = total / duration
                self.quality.set_frequency(measured, self.declared_sample_rate)
                if self.declared_sample_rate:
                    tol = self.frequency_tolerance
                    lo = self.declared_sample_rate * (1 - tol)
                    hi = self.declared_sample_rate * (1 + tol)
                    if measured < lo or measured > hi:
                        events.append(
                            ValidationEvent(
                                kind=ValidationEventKind.FREQUENCY_MISMATCH,
                                severity=ValidationSeverity.WARNING,
                                message=(
                                    f"fréquence mesurée {measured:.1f} Hz vs "
                                    f"déclarée {self.declared_sample_rate:.1f} Hz"
                                ),
                                device_id=self._device_id,
                                detail={
                                    "measured_hz": measured,
                                    "declared_hz": self.declared_sample_rate,
                                },
                            )
                        )
        return events

    def process(self, frame: SampleFrame) -> tuple[SampleFrame, list[ValidationEvent], int]:
        """Valide une trame.

        Returns (frame, events, dropped_samples_detected) where dropped_samples_detected
        is the number of missing samples inferred from gaps (to be declared).
        """
        events: list[ValidationEvent] = []
        events.extend(self._detect_counter_issues(frame))
        events.extend(self._check_signal_quality(frame))
        events.extend(self._update_frequency(frame))
        dropped = sum(e.dropped_samples for e in events)
        for e in events:
            self._emit(e)
        return frame, events, dropped

    async def run(
        self, source: AsyncIterator[SampleFrame]
    ) -> AsyncIterator[tuple[SampleFrame, int, bool]]:
        """Itère les trames validées.

        Yields (frame, dropped_samples_before_frame, gap_detected).
        ``gap_detected`` indique qu'un trou a été observé avant cette trame
        (utile au buffer pour fermer le bloc courant).
        """
        async for frame in source:
            processed, events, dropped = self.process(frame)
            gap = any(
                e.kind
                in {
                    ValidationEventKind.COUNTER_GAP,
                    ValidationEventKind.TIME_GAP,
                    ValidationEventKind.COUNTER_OUT_OF_ORDER,
                }
                and e.dropped_samples > 0
                for e in events
            )
            yield processed, dropped, gap
