"""Tests du registre de métriques (P13)."""

from __future__ import annotations

import pytest

from emg_agent.monitoring.metrics import BASE_COUNTERS, LatencyTracker, MetricsRegistry


def test_compteurs_de_base_initialises_a_zero() -> None:
    reg = MetricsRegistry(now=lambda: 0.0)
    snap = reg.snapshot()
    for name in BASE_COUNTERS:
        assert snap["counters"][name] == 0


def test_inc_compteur_existant_et_nouveau() -> None:
    reg = MetricsRegistry(now=lambda: 0.0)
    reg.inc("blocks_sent", 5)
    reg.inc("blocks_sent")
    reg.inc("custom_counter", 3)
    snap = reg.snapshot()
    assert snap["counters"]["blocks_sent"] == 6
    assert snap["counters"]["custom_counter"] == 3


def test_jauges_instantanees() -> None:
    reg = MetricsRegistry(now=lambda: 0.0)
    reg.set_gauge("outbox_depth", 42)
    reg.set_gauge("clock_skew_ms", -12.5)
    gauges = reg.snapshot()["gauges"]
    assert gauges["outbox_depth"] == 42
    assert gauges["clock_skew_ms"] == -12.5


def test_percentiles_p50_p95() -> None:
    tracker = LatencyTracker()
    for ms in range(1, 101):  # 1..100
        tracker.record(float(ms))
    summary = tracker.summary()
    assert summary["count"] == 100
    assert summary["p50_ms"] == pytest.approx(50.5)
    assert summary["p95_ms"] == pytest.approx(95.05)


def test_latence_vide_renvoie_none() -> None:
    summary = LatencyTracker().summary()
    assert summary == {"p50_ms": None, "p95_ms": None, "count": 0}


def test_reservoir_borne_les_valeurs() -> None:
    tracker = LatencyTracker(maxlen=3)
    for ms in (1.0, 2.0, 3.0, 4.0):
        tracker.record(ms)
    assert tracker.summary()["count"] == 3
    assert tracker.summary()["p50_ms"] == pytest.approx(3.0)


def test_uptime_horloge_injectable() -> None:
    t = [1000.0]
    reg = MetricsRegistry(now=lambda: t[0])
    t[0] = 1042.5
    assert reg.snapshot()["uptime_s"] == 42.5


def test_snapshot_latence_par_nom() -> None:
    reg = MetricsRegistry(now=lambda: 0.0)
    reg.record_latency("upload", 10.0)
    reg.record_latency("upload", 20.0)
    snap = reg.snapshot()
    assert snap["latency"]["upload"]["count"] == 2
    assert snap["latency"]["upload"]["p50_ms"] == pytest.approx(15.0)
