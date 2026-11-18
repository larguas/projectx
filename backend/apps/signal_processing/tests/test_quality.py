"""Tests de la qualité du signal : NaN/trous, saturation, fréquence réelle vs déclarée."""

from __future__ import annotations

import json

import numpy as np
import pytest

from apps.signal_processing.engine import ProcessingParams, Signal, assess_quality


def _signal(
    n_channels: int = 2, n_samples: int = 100, rate: float = 100.0, timestamps=None
) -> Signal:
    return Signal(
        samples=np.ones((n_channels, n_samples)),
        sample_rate=rate,
        data_type="emg_raw",
        channel_ids=tuple(f"ch_{i}" for i in range(n_channels)),
        timestamps=timestamps,
    )


class TestCleanSignal:
    def test_score_100_no_alerts(self) -> None:
        report = assess_quality(_signal(), ProcessingParams())
        assert report.score == 100.0
        assert report.alerts == ()
        assert report.ok is True
        assert report.checks_run == ("missing_values",)

    def test_checks_run_reflect_configuration(self) -> None:
        ts = np.arange(100) / 100.0
        sig = _signal(timestamps=ts)
        params = ProcessingParams(saturation_range=(-2.0, 2.0))
        report = assess_quality(sig, params)
        assert report.checks_run == ("missing_values", "saturation", "timestamps")
        assert report.score == 100.0


class TestMissingValues:
    def test_nan_detected_per_channel(self) -> None:
        sig = _signal()
        sig.samples[0, 10:15] = np.nan
        report = assess_quality(sig, ProcessingParams())
        assert len(report.alerts) == 1
        alert = report.alerts[0]
        assert alert.code == "missing_values"
        assert alert.severity == "warning"  # 5 % < 10 %
        assert alert.channel == 0
        assert (alert.start_idx, alert.end_idx) == (10, 15)
        assert alert.value == pytest.approx(0.05)

    def test_infinite_values_counted(self) -> None:
        sig = _signal()
        sig.samples[1, 7] = np.inf
        report = assess_quality(sig, ProcessingParams())
        assert [a.channel for a in report.alerts] == [1]

    def test_high_fraction_is_error_and_not_ok(self) -> None:
        sig = _signal()
        sig.samples[0, :20] = np.nan  # 20 % ≥ 10 %
        report = assess_quality(sig, ProcessingParams())
        assert report.alerts[0].severity == "error"
        assert report.ok is False


class TestSaturation:
    def test_in_range_no_alert(self) -> None:
        sig = _signal()  # tous les échantillons valent 1.0
        params = ProcessingParams(saturation_range=(-2.0, 2.0))
        assert assess_quality(sig, params).alerts == ()

    def test_out_of_range_warning_and_error_thresholds(self) -> None:
        sig = _signal()
        sig.samples[0, :3] = 5.0  # 3 % < 5 % → warning
        sig.samples[1, :10] = -5.0  # 10 % ≥ 5 % → error
        params = ProcessingParams(saturation_range=(-2.0, 2.0))
        report = assess_quality(sig, params)
        by_channel = {a.channel: a for a in report.alerts}
        assert set(by_channel) == {0, 1}
        assert all(a.code == "saturation" for a in report.alerts)
        assert by_channel[0].severity == "warning"
        assert by_channel[1].severity == "error"

    def test_boundary_values_counted_as_saturated(self) -> None:
        sig = _signal()
        sig.samples[0, 0] = 2.0  # exactement la borne haute → saturé (>=)
        params = ProcessingParams(saturation_range=(-2.0, 2.0))
        assert len(assess_quality(sig, params).alerts) == 1

    def test_configurable_range(self) -> None:
        sig = _signal()
        sig.samples[0] = 3.0
        wide = ProcessingParams(saturation_range=(-5.0, 5.0))
        narrow = ProcessingParams(saturation_range=(-2.0, 2.0))
        assert assess_quality(sig, wide).alerts == ()
        assert len(assess_quality(sig, narrow).alerts) == 1


class TestTimestamps:
    def test_consistent_timestamps_no_alert(self) -> None:
        ts = np.arange(200) / 100.0
        report = assess_quality(_signal(n_samples=200, timestamps=ts), ProcessingParams())
        assert report.alerts == ()

    def test_gap_detected_with_location_and_duration(self) -> None:
        ts = np.arange(200) / 100.0
        ts[100:] += 0.5  # gap de 0,5 s entre les échantillons 99 et 100
        report = assess_quality(_signal(n_samples=200, timestamps=ts), ProcessingParams())
        gaps = [a for a in report.alerts if a.code == "timestamp_gap"]
        assert len(gaps) == 1
        gap = gaps[0]
        assert gap.severity == "warning"
        assert (gap.start_idx, gap.end_idx) == (99, 100)
        assert gap.value == pytest.approx(0.51)

    def test_sample_rate_mismatch(self) -> None:
        ts = np.arange(200) / 48.0  # ~48 Hz réels vs 100 Hz déclarés
        report = assess_quality(_signal(n_samples=200, timestamps=ts), ProcessingParams())
        mismatches = [a for a in report.alerts if a.code == "sample_rate_mismatch"]
        assert len(mismatches) == 1
        assert mismatches[0].severity == "error"
        assert mismatches[0].value == pytest.approx(48.0, rel=1e-3)

    def test_tolerance_respected(self) -> None:
        ts = np.arange(200) / 99.0  # ~1 % d'écart → sous la tolérance de 2 %
        report = assess_quality(_signal(n_samples=200, timestamps=ts), ProcessingParams())
        assert report.alerts == ()

    def test_gap_below_threshold_ignored(self) -> None:
        ts = np.arange(200) / 100.0
        ts[50:] += 0.015  # gap de 0,025 s < seuil 3 × 0,01 s
        report = assess_quality(_signal(n_samples=200, timestamps=ts), ProcessingParams())
        assert [a for a in report.alerts if a.code == "timestamp_gap"] == []


class TestScore:
    def test_weights_per_alert(self) -> None:
        sig = _signal()
        sig.samples[0, :3] = np.nan  # missing_values → -5
        sig.samples[1, :7] = 5.0  # saturation (7 %) → error → -10
        params = ProcessingParams(saturation_range=(-2.0, 2.0))
        report = assess_quality(sig, params)
        assert report.score == pytest.approx(85.0)

    def test_gap_score_capped_at_five(self) -> None:
        ts = np.arange(100) / 100.0
        for k in range(20, 28):  # 8 gaps de 0,1 s
            ts[k:] += 0.1
        report = assess_quality(_signal(timestamps=ts), ProcessingParams())
        gaps = [a for a in report.alerts if a.code == "timestamp_gap"]
        assert len(gaps) == 8  # le rapport reste exhaustif…
        assert report.score == pytest.approx(75.0)  # …mais seuls 5 comptent : 100 - 5×5

    def test_score_floors_at_zero(self) -> None:
        ts = np.arange(100) / 48.0  # mismatch → -20
        for k in (50, 51):
            ts[k:] += 0.1  # 2 gaps → -10
        samples = np.ones((10, 100))
        for ch in range(5):
            samples[ch, :20] = np.nan  # 5 × missing (20 %) → -25
        for ch in range(5, 10):
            samples[ch] = 15.0  # 5 × saturation (100 %) → -50
        sig = Signal(samples=samples, sample_rate=100.0, data_type="emg_raw", timestamps=ts)
        report = assess_quality(sig, ProcessingParams(saturation_range=(-10.0, 10.0)))
        # Poids totaux : 25 + 50 + 20 + 10 = 105 → score borné à 0.
        assert report.score == 0.0


class TestQualityReportSerialization:
    def test_to_dict_and_json(self) -> None:
        sig = _signal()
        sig.samples[0, :3] = np.nan
        report = assess_quality(sig, ProcessingParams())
        d = report.to_dict()
        json.dumps(d)  # ne doit pas lever
        assert d["score"] == pytest.approx(95.0)
        assert d["ok"] is True
        assert (d["n_channels"], d["n_samples"]) == (2, 100)
        assert d["duration_s"] == pytest.approx(0.99)
        assert "missing_values" in d["checks_run"]
        assert set(d["alerts"][0]) == {
            "code",
            "message",
            "severity",
            "channel",
            "start_idx",
            "end_idx",
            "value",
        }
