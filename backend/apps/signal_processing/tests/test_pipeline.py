"""Tests du pipeline : adaptation au ``data_type``, reproductibilité, sérialisation.

Règle structurante vérifiée ici : un signal déjà rectifié ou enveloppé n'est jamais
re-filtre, et les features inadaptées à son état sont remplies de NaN avec une note.
"""

from __future__ import annotations

import json

import numpy as np
import pytest

from apps.signal_processing.engine import (
    ALGORITHM_VERSION,
    FEATURE_NAMES,
    ProcessingParams,
    Signal,
    SignalError,
    load_csv,
    load_npz,
    run,
)


class TestRunEmgRaw:
    def test_full_chain(self, emg_burst_signal: Signal) -> None:
        result = run(emg_burst_signal)
        assert result.quality.score == pytest.approx(100.0)
        assert set(result.results) == {"emg_features", "emg_activation"}
        assert set(result.intermediates) == {"emg_filtered", "emg_envelope"}
        assert result.algorithm_version == ALGORITHM_VERSION

        # Schéma fixe des features : 2 s @ 500 Hz, fenêtre 0,25 s / recouvrement 50 % → 15 fenêtres.
        features = result.results["emg_features"].values
        for name in FEATURE_NAMES:
            assert features[name].shape == (2, 15)
            assert np.isfinite(features[name]).all()
        # Signal brut : aucune note (tout est calculé).
        assert result.results["emg_features"].notes == ()

        # Activation : burst 0,6–1,4 s détecté sur chaque canal.
        activation = result.results["emg_activation"].values
        for channel in ("ch_01", "ch_02"):
            info = activation[channel]
            assert info["n_phases"] == 1
            t_start, t_end = info["phases"][0]
            assert t_start == pytest.approx(0.6, abs=0.1)
            assert t_end == pytest.approx(1.4, abs=0.1)
            assert 0.3 < info["activation_ratio"] < 0.6

    def test_default_params_when_none(self, emg_burst_signal: Signal) -> None:
        result = run(emg_burst_signal)
        assert result.params == ProcessingParams()

    def test_notch_applied_when_enabled(self, emg_burst_signal: Signal) -> None:
        result = run(emg_burst_signal, ProcessingParams(notch_enabled=True))
        assert result.quality.score == pytest.approx(100.0)
        # Le notch (50 Hz) ne doit pas dégrader la détection du burst (~15 Hz).
        activation = result.results["emg_activation"].values
        for channel in ("ch_01", "ch_02"):
            assert activation[channel]["n_phases"] == 1

    def test_mvc_normalization_scales_amplitude_features_only(
        self, emg_burst_signal: Signal
    ) -> None:
        mvc = 10.0
        plain = run(emg_burst_signal).results["emg_features"].values
        scaled = (
            run(emg_burst_signal, ProcessingParams(mvc_value=mvc)).results["emg_features"].values
        )
        for name in ("rms", "mav", "iemg", "peak"):
            np.testing.assert_allclose(scaled[name], plain[name] * 100.0 / mvc)
        # Les features spectrales ne sont pas touchées par la normalisation MVC.
        for name in ("mean_freq", "median_freq", "zero_crossing_rate", "waveform_length"):
            np.testing.assert_allclose(scaled[name], plain[name])


class TestRunEmgRectified:
    def test_no_refilter_and_spectral_features_nan(self, emg_sine_signal: Signal) -> None:
        rectified = Signal(
            samples=np.abs(emg_sine_signal.samples),
            sample_rate=emg_sine_signal.sample_rate,
            data_type="emg_rectified",
        )
        result = run(rectified)
        # Jamais re-filtré : pas d'intermédiaire filtré ; l'enveloppe est toujours produite.
        assert set(result.intermediates) == {"emg_envelope"}
        notes = result.results["emg_features"].notes
        assert any("déjà rectifié" in note for note in notes)

        features = result.results["emg_features"].values
        for name in ("mean_freq", "median_freq", "zero_crossing_rate", "waveform_length"):
            assert np.isnan(features[name]).all()
        for name in ("rms", "mav", "iemg", "peak"):
            assert np.isfinite(features[name]).all()


class TestRunEmgEnvelope:
    def test_amplitude_features_only_and_no_intermediates(self) -> None:
        envelope_signal = Signal(
            samples=np.full((1, 100), 2.0), sample_rate=100.0, data_type="emg_envelope"
        )
        result = run(envelope_signal)
        # Le signal fourni est déjà l'enveloppe : aucun intermédiaire dérivé.
        assert result.intermediates == {}
        notes = result.results["emg_features"].notes
        assert any("déjà enveloppé" in note for note in notes)

        features = result.results["emg_features"].values
        # Constante 2,0 : rms/mav/peak exactement 2,0 ; le reste est NaN.
        np.testing.assert_allclose(features["rms"], 2.0)
        np.testing.assert_allclose(features["mav"], 2.0)
        np.testing.assert_allclose(features["peak"], 2.0)
        for name in ("iemg", "mean_freq", "median_freq", "zero_crossing_rate", "waveform_length"):
            assert np.isnan(features[name]).all()

        # L'activation reste calculée (sur le signal lui-même, ici).
        activation = result.results["emg_activation"].values
        assert set(activation) == {"channel_0"}


class TestRunImu:
    def test_imu_accel(self, imu_reps_signal: Signal) -> None:
        result = run(imu_reps_signal)
        assert result.quality.score == pytest.approx(100.0)
        assert set(result.results) == {"imu_accel_norm", "imu_repetitions"}
        assert result.intermediates == {}

    def test_imu_gyro(self, imu_reps_signal: Signal) -> None:
        gyro = Signal(
            samples=imu_reps_signal.samples,
            sample_rate=imu_reps_signal.sample_rate,
            data_type="imu_gyro",
            channel_ids=imu_reps_signal.channel_ids,
        )
        result = run(gyro)
        assert set(result.results) == {"imu_angular_speed", "imu_repetitions"}

    def test_imu_orientation(self) -> None:
        quat = np.array([1.0, 0.0, 0.0, 0.0])
        sig = Signal(
            samples=np.repeat(quat[:, None], 50, axis=1),
            sample_rate=100.0,
            data_type="imu_orientation",
            channel_ids=("w", "x", "y", "z"),
        )
        result = run(sig)
        assert set(result.results) == {"imu_orientation_euler"}


class TestRunErrors:
    def test_unsupported_data_type(self) -> None:
        bad = Signal(samples=np.ones((1, 100)), sample_rate=500.0, data_type="ecg_raw")
        with pytest.raises(SignalError, match="non pris en charge"):
            run(bad)

    def test_short_signal_rejected(self) -> None:
        # 50 échantillons < une fenêtre de 0,25 s à 500 Hz (125 échantillons).
        short = Signal(samples=np.ones((1, 50)), sample_rate=500.0, data_type="emg_raw")
        with pytest.raises(SignalError, match="réduisez window_duration_s"):
            run(short, ProcessingParams(bandpass_enabled=False))


class TestPipelineResult:
    def test_to_dict_and_json(self, emg_burst_signal: Signal) -> None:
        result = run(emg_burst_signal)
        data = result.to_dict()
        assert set(data) == {
            "algorithm_version",
            "quality",
            "results",
            "intermediates",
            "params",
            "input_metadata",
        }
        assert data["algorithm_version"] == ALGORITHM_VERSION
        assert data["quality"]["score"] == pytest.approx(100.0)
        # Les signaux intermédiaires sont décrits par leurs métadonnées, pas leurs échantillons.
        assert data["intermediates"]["emg_filtered"]["data_type"] == "emg_raw"
        assert data["intermediates"]["emg_envelope"]["data_type"] == "emg_envelope"
        assert "samples" not in data["intermediates"]["emg_filtered"]
        # Sérialisation JSON complète (valeurs + traçabilité).
        assert json.loads(result.to_json()) == data

    def test_reproducible(self, emg_burst_signal: Signal) -> None:
        first = run(emg_burst_signal).to_dict()
        second = run(emg_burst_signal).to_dict()
        assert first == second


class TestAcceptance:
    def test_csv_fixture_end_to_end(self, data_dir) -> None:
        signal_data = load_csv(data_dir / "sample_emg.csv", data_type="emg_raw", sample_rate=500.0)
        assert signal_data.n_channels == 4 and signal_data.n_samples == 1000

        result = run(signal_data)
        assert result.quality.score == pytest.approx(100.0)
        features = result.results["emg_features"].values
        for name in FEATURE_NAMES:
            assert features[name].shape == (4, 15)
            assert np.isfinite(features[name]).all()
        activation = result.results["emg_activation"].values
        assert set(activation) == {"ch_01", "ch_02", "ch_03", "ch_04"}

    def test_npz_fixture_end_to_end(self, data_dir) -> None:
        signals = load_npz(data_dir / "sample_emg_imu.npz")
        assert set(signals) == {"emg_raw", "imu_accel"}

        emg_result = run(signals["emg_raw"])
        assert emg_result.quality.score == pytest.approx(100.0)
        assert set(emg_result.results) == {"emg_features", "emg_activation"}

        imu_result = run(signals["imu_accel"])
        assert set(imu_result.results) == {"imu_accel_norm", "imu_repetitions"}
