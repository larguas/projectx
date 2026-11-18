"""Tests des features EMG : temporelles et spectrales, fenêtrage, MVC, activation."""

from __future__ import annotations

import json

import numpy as np
import pytest

from apps.signal_processing.engine import (
    AMPLITUDE_FEATURES,
    FEATURE_NAMES,
    MIN_SPECTRAL_SAMPLES,
    Signal,
    SignalError,
    compute_windowed_features,
    detect_activation,
)
from apps.signal_processing.engine.features_emg import _feature_value
from apps.signal_processing.engine.windows import compute_windows

RATE = 500.0


def _sine_signal(duration_s: float = 2.0, amplitude: float = 2.0, freq_hz: float = 25.0) -> Signal:
    t = np.arange(int(duration_s * RATE)) / RATE
    x = (amplitude * np.sin(2.0 * np.pi * freq_hz * t))[None, :]
    return Signal(samples=x, sample_rate=RATE, data_type="emg_raw")


class TestTemporalFeatures:
    """Sinus 25 Hz A=2 : valeurs exactes connues sur des fenêtres de périodes entières."""

    @staticmethod
    def _windows(n_samples: int = 1000, duration_s: float = 0.4) -> list:
        # 0,4 s = 200 échantillons = exactement 10 périodes du sinus 25 Hz.
        return compute_windows(n_samples, RATE, duration_s, overlap_ratio=0.0)

    def test_rms_exact_on_full_periods(self) -> None:
        features, _ = compute_windowed_features(_sine_signal().samples, RATE, self._windows())
        np.testing.assert_allclose(features["rms"], np.sqrt(2.0), atol=1e-9)

    def test_mav_close_to_theoretical(self) -> None:
        features, _ = compute_windowed_features(_sine_signal().samples, RATE, self._windows())
        # Moyenne discrète de |sin| sur période entière ≈ 2/π (léger biais de grille).
        np.testing.assert_allclose(features["mav"], 4.0 / np.pi, rtol=1e-2)

    def test_peak_exact(self) -> None:
        features, _ = compute_windowed_features(_sine_signal().samples, RATE, self._windows())
        np.testing.assert_allclose(features["peak"], 2.0, atol=1e-9)

    def test_iemg_is_mav_times_window_duration(self) -> None:
        windows = self._windows()
        features, _ = compute_windowed_features(_sine_signal().samples, RATE, windows)
        expected = features["mav"] * np.array([w.duration_s for w in windows])
        np.testing.assert_allclose(features["iemg"], expected, rtol=1e-12)

    def test_zero_crossing_rate_close_to_twice_frequency(self) -> None:
        # Fenêtre 1 s = 500 échantillons = 25 périodes → ~2f zéros par seconde.
        windows = self._windows(duration_s=1.0)
        features, _ = compute_windowed_features(_sine_signal().samples, RATE, windows)
        assert features["zero_crossing_rate"][0] == pytest.approx(50.0, rel=0.03)

    def test_waveform_length_close_to_four_amplitudes_per_period(self) -> None:
        # WL continue d'un sinus = 4A par période → 80 sur 10 périodes.
        features, _ = compute_windowed_features(_sine_signal().samples, RATE, self._windows())
        assert features["waveform_length"][0, 0] == pytest.approx(80.0, rel=0.1)

    def test_output_shapes_and_names(self) -> None:
        rng = np.random.default_rng(0)
        x = rng.standard_normal((3, 500))
        windows = compute_windows(500, RATE, 0.25, overlap_ratio=0.5)
        features, notes = compute_windowed_features(x, RATE, windows)
        assert set(features) == set(FEATURE_NAMES)
        assert notes == []
        for name in FEATURE_NAMES:
            assert features[name].shape == (3, len(windows))


class TestSpectralFeatures:
    def test_mean_and_median_freq_of_pure_sine(self) -> None:
        windows = compute_windows(1000, RATE, 1.0, overlap_ratio=0.0)
        features, _ = compute_windowed_features(_sine_signal().samples, RATE, windows)
        assert features["mean_freq"][0] == pytest.approx(25.0, abs=3.0)
        assert features["median_freq"][0] == pytest.approx(25.0, abs=3.0)

    def test_short_segment_gives_nan(self) -> None:
        sig = _sine_signal(duration_s=0.1)  # 50 échantillons
        windows = compute_windows(
            50, RATE, 0.02, overlap_ratio=0.0
        )  # fenêtres de 10 < MIN_SPECTRAL_SAMPLES
        features, _ = compute_windowed_features(sig.samples, RATE, windows)
        assert np.all(np.isnan(features["mean_freq"]))
        assert np.all(np.isnan(features["median_freq"]))
        assert not np.any(np.isnan(features["rms"]))

    def test_min_spectral_samples_boundary(self) -> None:
        # Fenêtre de exactement MIN_SPECTRAL_SAMPLES échantillons → calculée (pas NaN).
        n = MIN_SPECTRAL_SAMPLES
        x = _sine_signal(duration_s=n / RATE).samples
        windows = compute_windows(n, RATE, n / RATE, overlap_ratio=0.0)
        features, _ = compute_windowed_features(x, RATE, windows)
        assert not np.any(np.isnan(features["mean_freq"]))

    def test_zero_power_gives_nan(self) -> None:
        x = np.zeros((1, 100))
        windows = compute_windows(100, RATE, 0.2, overlap_ratio=0.0)
        features, _ = compute_windowed_features(x, RATE, windows)
        assert np.all(np.isnan(features["mean_freq"]))
        assert np.all(np.isnan(features["median_freq"]))

    def test_unknown_feature_name_rejected(self) -> None:
        with pytest.raises(SignalError, match="feature inconnue"):
            _feature_value("bogus", np.ones(10), 0.1, RATE)

    def test_zero_crossing_zero_duration(self) -> None:
        # Fenêtre d'un échantillon → durée nulle → taux de ZC = 0 par convention.
        assert _feature_value("zero_crossing_rate", np.array([1.0]), 0.0, RATE) == 0.0


class TestAllowedAndMvc:
    def test_disallowed_features_are_nan_with_note(self) -> None:
        x = _sine_signal().samples
        windows = compute_windows(1000, RATE, 0.4, overlap_ratio=0.0)
        features, notes = compute_windowed_features(x, RATE, windows, allowed=frozenset({"rms"}))
        assert np.all(np.isfinite(features["rms"]))
        for name in FEATURE_NAMES:
            if name != "rms":
                assert np.all(np.isnan(features[name]))
        assert len(notes) == 1
        assert "mean_freq" in notes[0] and "mav" in notes[0]

    def test_unknown_allowed_feature_rejected(self) -> None:
        x = _sine_signal().samples
        windows = compute_windows(1000, RATE, 0.4, overlap_ratio=0.0)
        with pytest.raises(SignalError, match="features inconnues"):
            compute_windowed_features(x, RATE, windows, allowed=frozenset({"rms", "bogus"}))

    def test_mvc_scales_amplitude_features_only(self) -> None:
        x = _sine_signal().samples
        windows = compute_windows(1000, RATE, 0.4, overlap_ratio=0.0)
        plain, _ = compute_windowed_features(x, RATE, windows)
        scaled, _ = compute_windowed_features(x, RATE, windows, mvc_value=10.0)
        for name in AMPLITUDE_FEATURES:
            np.testing.assert_allclose(scaled[name], plain[name] * 10.0, rtol=1e-12)
        for name in set(FEATURE_NAMES) - AMPLITUDE_FEATURES:
            np.testing.assert_allclose(scaled[name], plain[name])


class TestDetectActivation:
    """Enveloppe déterministe : baseline 1 ± 0,1 (oscillation 5 Hz) + burst constant 5,0."""

    @staticmethod
    def _envelope(
        burst_start: float = 0.8, burst_end: float = 1.6
    ) -> tuple[np.ndarray, np.ndarray]:
        t = np.arange(1000) / RATE
        env = 1.0 + 0.1 * np.sin(2.0 * np.pi * 5.0 * t)
        burst = (t >= burst_start) & (t < burst_end)
        return np.where(burst, 5.0, env), t

    def test_burst_detected_as_single_phase(self) -> None:
        env, t = self._envelope()
        result = detect_activation(env, t, baseline_s=0.5, k_sigma=3.0, min_duration_s=0.1)
        assert result["n_phases"] == 1
        t0, t1 = result["phases"][0]
        assert t0 == pytest.approx(0.8, abs=0.01)
        assert t1 == pytest.approx(1.598, abs=0.01)
        # Seuil ≈ moyenne(baseline 1 ± 0,1) + 3σ → entre 1,1 et 1,3.
        assert result["threshold"] == pytest.approx(1.2, abs=0.1)
        assert result["activation_ratio"] == pytest.approx(0.798 / 1.998, rel=0.05)

    def test_short_burst_filtered_by_min_duration(self) -> None:
        env, t = self._envelope(burst_start=1.0, burst_end=1.05)  # durée 0,048 s < 0,1 s
        result = detect_activation(env, t, baseline_s=0.5, k_sigma=3.0, min_duration_s=0.1)
        assert result["n_phases"] == 0
        assert result["activation_ratio"] == 0.0

    def test_threshold_is_baseline_mean_plus_k_std(self) -> None:
        env, t = self._envelope()
        baseline = env[: int(0.5 * RATE)]
        expected = float(np.mean(baseline) + 3.0 * np.std(baseline))
        result = detect_activation(env, t, baseline_s=0.5, k_sigma=3.0)
        assert result["threshold"] == pytest.approx(expected, rel=1e-12)

    def test_result_is_json_serializable(self) -> None:
        env, t = self._envelope()
        json.dumps(detect_activation(env, t, baseline_s=0.5, k_sigma=3.0))

    def test_length_mismatch_rejected(self) -> None:
        with pytest.raises(SignalError, match="longueurs différentes"):
            detect_activation(np.ones(10), np.ones(9), baseline_s=0.1, k_sigma=1.0)
