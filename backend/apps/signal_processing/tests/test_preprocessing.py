"""Tests du prétraitement : filtres zéro-phase, Nyquist, rectification, enveloppe, RMS."""

from __future__ import annotations

import numpy as np
import pytest

from apps.signal_processing.engine import (
    SignalError,
    bandpass_filter,
    envelope,
    notch_filter,
    rectify,
    rms,
)

RATE = 500.0


def _sine(
    freq_hz: float, duration_s: float = 2.0, amplitude: float = 2.0, rate: float = RATE
) -> np.ndarray:
    t = np.arange(int(duration_s * rate)) / rate
    return (amplitude * np.sin(2.0 * np.pi * freq_hz * t))[None, :]


class TestBandpassFilter:
    def test_in_band_sine_preserved(self) -> None:
        x = _sine(50.0)
        y = bandpass_filter(x, RATE, 30.0, 150.0)
        assert y.shape == x.shape
        rms_ratio = np.sqrt(np.mean(y**2)) / np.sqrt(np.mean(x**2))
        assert rms_ratio == pytest.approx(1.0, rel=0.02)
        # Zéro-phase : aucun décalage temporel (corrélation ≈ 1).
        assert np.corrcoef(x.ravel(), y.ravel())[0, 1] > 0.999

    def test_low_frequency_attenuated(self) -> None:
        y = bandpass_filter(_sine(5.0), RATE, 30.0, 150.0)
        # Zone centrale : les transitoires de bord du filtrage zéro-phase sont exclus.
        assert np.max(np.abs(y[0, 200:-200])) < 1e-3

    def test_high_frequency_attenuated(self) -> None:
        y = bandpass_filter(_sine(220.0), RATE, 30.0, 150.0)
        assert np.max(np.abs(y[0, 200:-200])) < 1e-3

    @pytest.mark.parametrize(("low", "high"), [(30.0, 30.0), (0.0, 100.0), (200.0, 30.0)])
    def test_invalid_band(self, low: float, high: float) -> None:
        with pytest.raises(SignalError, match="passe-bande"):
            bandpass_filter(_sine(50.0), RATE, low, high)

    @pytest.mark.parametrize(("rate", "high"), [(500.0, 250.0), (100.0, 60.0)])
    def test_high_bound_at_or_above_nyquist_rejected(self, rate: float, high: float) -> None:
        with pytest.raises(SignalError, match="Nyquist"):
            bandpass_filter(_sine(50.0, duration_s=4.0, rate=rate), rate, 30.0, high)

    def test_signal_too_short(self) -> None:
        with pytest.raises(SignalError, match="trop court"):
            bandpass_filter(np.ones((1, 10)), RATE, 30.0, 150.0)


class TestNotchFilter:
    def _amplitudes(self, y: np.ndarray) -> dict[int, float]:
        chunk = y[2000:8000]
        spectrum = np.abs(np.fft.rfft(chunk)) * 2 / len(chunk)
        hz_per_bin = RATE / len(chunk)
        return {freq: spectrum[round(freq / hz_per_bin)] for freq in (10, 50, 60)}

    def test_removes_target_frequency_keeps_others(self) -> None:
        # Signal long : les effets de bord du filtrage zéro-phase restent localisés.
        x = _sine(10.0, duration_s=10.0, amplitude=1.0) + _sine(
            50.0, duration_s=10.0, amplitude=1.0
        )
        amps = self._amplitudes(notch_filter(x, RATE, 50.0)[0])
        assert amps[10] == pytest.approx(1.0, abs=0.05)
        # iirnotch : le zéro n'est pas exact en précision flottante — rejet ≈ 40 dB.
        assert amps[50] < 1e-2

    def test_60_hz_configurable(self) -> None:
        x = _sine(60.0, duration_s=10.0, amplitude=1.0)
        amps = self._amplitudes(notch_filter(x, RATE, 60.0)[0])
        assert amps[60] < 1e-2

    def test_freq_at_nyquist_rejected(self) -> None:
        with pytest.raises(SignalError, match="Nyquist"):
            notch_filter(_sine(50.0, duration_s=4.0, rate=100.0), 100.0, 60.0)

    def test_invalid_freq(self) -> None:
        with pytest.raises(SignalError, match="notch_freq_hz"):
            notch_filter(_sine(50.0), RATE, 0.0)

    def test_signal_too_short(self) -> None:
        with pytest.raises(SignalError, match="trop court"):
            notch_filter(np.ones((1, 5)), RATE, 50.0)


class TestRectify:
    def test_absolute_value(self) -> None:
        x = _sine(25.0)
        np.testing.assert_array_equal(rectify(x), np.abs(x))
        assert np.all(rectify(x) >= 0)


class TestEnvelope:
    def test_rms_of_constant(self) -> None:
        y = envelope(np.full((1, 100), 3.0), RATE, method="rms", window_s=0.1)
        np.testing.assert_allclose(y, 3.0, atol=1e-9)

    def test_rms_of_sine_is_amplitude_over_sqrt2(self) -> None:
        y = envelope(_sine(25.0), RATE, method="rms", window_s=0.1)
        assert np.mean(y[0, 400:600]) == pytest.approx(2.0 / np.sqrt(2), rel=0.01)

    def test_lowpass_attenuates_high_frequency(self) -> None:
        # Coupure 1/0,1 = 10 Hz : le sinus 25 Hz est fortement atténué.
        y = envelope(_sine(25.0, duration_s=4.0), RATE, method="lowpass", window_s=0.1)
        assert np.max(np.abs(y[0, 400:-400])) < 0.2

    def test_lowpass_passes_constant(self) -> None:
        y = envelope(np.full((1, 400), 3.0), RATE, method="lowpass", window_s=0.1)
        np.testing.assert_allclose(y[0, 100:-100], 3.0, atol=1e-6)

    def test_lowpass_cutoff_at_nyquist_rejected(self) -> None:
        with pytest.raises(SignalError, match="Nyquist"):
            envelope(np.ones((1, 100)), 100.0, method="lowpass", window_s=0.02)

    def test_unknown_method(self) -> None:
        with pytest.raises(SignalError, match="méthode d'enveloppe inconnue"):
            envelope(np.ones((1, 100)), RATE, method="moyenne")


class TestRms:
    def test_global_rms_per_channel(self) -> None:
        # 1000 échantillons = 50 périodes exactes du sinus 25 Hz → RMS = A/√2.
        x = np.vstack([_sine(25.0), np.full((1, 1000), 3.0)])
        np.testing.assert_allclose(rms(x), [2.0 / np.sqrt(2), 3.0], rtol=1e-9)
