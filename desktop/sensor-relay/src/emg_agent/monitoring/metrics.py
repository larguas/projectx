"""P13 — registre de métriques du daemon (compteurs, jauges, latences).

Classe pure et synchrone : aucune I/O. Alimenté par les callbacks/événements
de ``control.core`` ; consommé via :meth:`snapshot` dans ``/v1/status``.
L'horloge est injectable pour les tests. Les valeurs sont à l'échelle du
daemon (pas par séance) ; la qualité de séance reste dans ``status.quality``.
"""

from __future__ import annotations

import math
import time
from collections import deque
from collections.abc import Callable
from typing import Any

#: Compteurs initialisés à zéro (clés stables pour l'UI / le statut).
BASE_COUNTERS: tuple[str, ...] = (
    "frames_received",
    "blocks_formatted",
    "blocks_sent",
    "blocks_acked",
    "bytes_sent",
    "samples_dropped",
    "sensor_reconnections",
    "upload_failures",
    "alerts_emitted",
)


def _percentile(sorted_vals: list[float], pct: float) -> float:
    """Percentile par interpolation linéaire sur une liste triée."""
    if not sorted_vals:
        return 0.0
    k = (len(sorted_vals) - 1) * (pct / 100.0)
    lo, hi = math.floor(k), math.ceil(k)
    if lo == hi:
        return round(sorted_vals[int(k)], 3)
    return round(sorted_vals[lo] + (sorted_vals[hi] - sorted_vals[lo]) * (k - lo), 3)


class LatencyTracker:
    """Réservoir borné de latences (ms) avec p50/p95."""

    def __init__(self, maxlen: int = 1024) -> None:
        self._values: deque[float] = deque(maxlen=maxlen)

    def record(self, ms: float) -> None:
        self._values.append(ms)

    def summary(self) -> dict[str, Any]:
        if not self._values:
            return {"p50_ms": None, "p95_ms": None, "count": 0}
        vals = sorted(self._values)
        return {
            "p50_ms": _percentile(vals, 50),
            "p95_ms": _percentile(vals, 95),
            "count": len(vals),
        }


class MetricsRegistry:
    """Compteurs/jauges/latences du daemon, consultables sans blocage."""

    def __init__(self, *, now: Callable[[], float] | None = None) -> None:
        self._now = now or time.monotonic
        self._counters: dict[str, int] = dict.fromkeys(BASE_COUNTERS, 0)
        self._gauges: dict[str, float] = {}
        self._latencies: dict[str, LatencyTracker] = {}
        self.started_at: float = self._now()

    def inc(self, name: str, n: int = 1) -> None:
        """Incrément un compteur (créé à la volée si inconnu)."""
        self._counters[name] = self._counters.get(name, 0) + n

    def counter(self, name: str) -> int:
        """Valeur d'un compteur (0 s'il est inconnu)."""
        return self._counters.get(name, 0)

    def set_gauge(self, name: str, value: float) -> None:
        """Positionne une jauge (valeur instantanée)."""
        self._gauges[name] = value

    def record_latency(self, name: str, ms: float) -> None:
        """Enregistre une latence (ms) dans le réservoir de ``name``."""
        self._latencies.setdefault(name, LatencyTracker()).record(ms)

    def snapshot(self) -> dict[str, Any]:
        """Instantané JSON-serialisable pour ``/v1/status``."""
        return {
            "uptime_s": round(self._now() - self.started_at, 1),
            "counters": dict(self._counters),
            "gauges": dict(self._gauges),
            "latency": {name: t.summary() for name, t in self._latencies.items()},
        }
