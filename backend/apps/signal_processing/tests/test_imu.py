"""Tests de l'analyse IMU : normes, répétitions, phases, régularité, orientation.

Valeurs de référence exactes : sinus 1 Hz @ 100 Hz (période = 100 échantillons) →
pics aux indices 25 + k·100, creux aux indices 75 + k·100 sur 5 s.
"""

from __future__ import annotations

import numpy as np
import pytest

from apps.signal_processing.engine import (
    ALGORITHM_VERSION,
    ProcessingParams,
    Signal,
    SignalError,
    acceleration_norm,
    analyze_imu,
    angular_speed,
    detect_repetitions,
    segment_phases,
)

RATE = 100.0


def _sine_reference(n_samples: int = 500, rate: float = RATE) -> np.ndarray:
    t = np.arange(n_samples) / rate
    return np.sin(2.0 * np.pi * 1.0 * t)


def _pulse_reference(
    centers_s: list[float], n_samples: int = 500, rate: float = RATE
) -> np.ndarray:
    """Impulsions triangulaires d'amplitude 1 aux temps donnés (pics exacts)."""
    t = np.arange(n_samples) / rate
    ref = np.zeros(n_samples)
    for center in centers_s:
        ref += np.maximum(0.0, 1.0 - np.abs(t - center) / 0.2)
    return ref


class TestNorms:
    def test_acceleration_norm_3_4_5_triangle(self) -> None:
        samples = np.array([[3.0, 3.0], [4.0, 4.0], [0.0, 0.0]])
        sig = Signal(samples=samples, sample_rate=RATE, data_type="imu_accel")
        np.testing.assert_allclose(acceleration_norm(sig), [5.0, 5.0])

    def test_angular_speed_is_gyro_norm(self) -> None:
        samples = np.array([[1.0, 1.0], [2.0, 2.0], [0.0, 0.0]])
        sig = Signal(samples=samples, sample_rate=RATE, data_type="imu_gyro")
        np.testing.assert_allclose(angular_speed(sig), [np.sqrt(5.0)] * 2)

    def test_fixture_norm_is_abs_z(self, imu_reps_signal: Signal) -> None:
        # x et y nuls → la norme est |z| (le sinus porté par l'axe z).
        np.testing.assert_allclose(
            acceleration_norm(imu_reps_signal), np.abs(imu_reps_signal.samples[2])
        )


class TestDetectRepetitions:
    def test_peaks_of_periodic_sine(self) -> None:
        idx = detect_repetitions(_sine_reference(), RATE)
        np.testing.assert_array_equal(idx, [25, 125, 225, 325, 425])

    def test_valley_mode(self) -> None:
        idx = detect_repetitions(_sine_reference(), RATE, mode="valley")
        np.testing.assert_array_equal(idx, [75, 175, 275, 375, 475])

    def test_min_distance_filters_close_peaks(self) -> None:
        idx = detect_repetitions(_sine_reference(), RATE, min_distance_s=2.0)
        np.testing.assert_array_equal(idx, [25, 225, 425])

    def test_flat_signal_has_no_extrema(self) -> None:
        assert detect_repetitions(np.zeros(100), RATE).size == 0

    def test_2d_reference_rejected(self) -> None:
        with pytest.raises(SignalError, match="doit être 1D"):
            detect_repetitions(np.ones((2, 10)), RATE)

    def test_unknown_mode_rejected(self) -> None:
        with pytest.raises(SignalError, match="mode inconnu"):
            detect_repetitions(_sine_reference(), RATE, mode="sommet")


class TestSegmentPhases:
    def test_alternating_extrema_give_up_down_phases(self) -> None:
        phases = segment_phases(np.zeros(200), RATE, peaks_idx=[25, 125], valleys_idx=[75])
        assert [p["type"] for p in phases] == ["down", "up"]
        assert phases[0]["t_start"] == pytest.approx(0.25)
        assert phases[0]["t_end"] == pytest.approx(0.75)
        assert phases[1]["t_end"] == pytest.approx(1.25)
        for phase in phases:
            assert phase["duration_s"] == pytest.approx(0.5)

    def test_consecutive_extrema_of_same_kind_ignored(self) -> None:
        # Deux pics sans creux entre eux ne définissent pas de phase complète.
        phases = segment_phases(np.zeros(200), RATE, peaks_idx=[25, 125], valleys_idx=[])
        assert phases == []


class TestAnalyzeImu:
    def test_accel_repetitions_phases_and_regularity(self, imu_reps_signal: Signal) -> None:
        results = analyze_imu(imu_reps_signal, ProcessingParams())
        assert set(results) == {"imu_accel_norm", "imu_repetitions"}

        result = results["imu_repetitions"]
        values = result.values
        assert values["reference_axis"] == "z"
        assert values["n_repetitions"] == 5
        np.testing.assert_allclose(values["repetition_times"], [0.25, 1.25, 2.25, 3.25, 4.25])
        # 5 pics / 5 creux alternés → 9 phases (5 descentes, 4 montées), toutes de 0,5 s.
        assert [p["type"] for p in values["phases"]] == ["down", "up"] * 4 + ["down"]
        assert values["phase_duration_mean_s"]["down"] == pytest.approx(0.5)
        assert values["phase_duration_mean_s"]["up"] == pytest.approx(0.5)
        # Intervalles parfaitement réguliers → régularité = 1.
        np.testing.assert_allclose(values["inter_rep_intervals_s"], [1.0] * 4)
        assert values["regularity"] == pytest.approx(1.0)

        # Traçabilité complète du résultat.
        assert result.algorithm_version == ALGORITHM_VERSION
        assert result.sample_rate == RATE
        assert result.input_metadata["data_type"] == "imu_accel"
        assert result.params["rep_mode"] == "peak"

    def test_gyro_angular_speed_and_repetitions(self, imu_reps_signal: Signal) -> None:
        gyro = Signal(
            samples=imu_reps_signal.samples * 2.0,
            sample_rate=RATE,
            data_type="imu_gyro",
            channel_ids=imu_reps_signal.channel_ids,
        )
        results = analyze_imu(gyro, ProcessingParams())
        assert set(results) == {"imu_angular_speed", "imu_repetitions"}
        expected = np.linalg.norm(gyro.samples, axis=0)
        np.testing.assert_allclose(results["imu_angular_speed"].values, expected)
        assert results["imu_repetitions"].values["n_repetitions"] == 5

    def test_reference_axis_selects_channel(self) -> None:
        t = np.arange(500) / RATE
        samples = np.vstack([np.sin(2.0 * np.pi * t), np.zeros(500), np.zeros(500)])
        sig = Signal(
            samples=samples, sample_rate=RATE, data_type="imu_accel", channel_ids=("x", "y", "z")
        )
        values = analyze_imu(sig, ProcessingParams(imu_reference_axis="x"))[
            "imu_repetitions"
        ].values
        assert values["reference_axis"] == "x"
        assert values["n_repetitions"] == 5

    def test_irregular_repetitions_lower_regularity(self) -> None:
        # Pics à 0,25 / 1,25 / 4,75 s → intervalles 1,0 s puis 3,5 s.
        ref = _pulse_reference([0.25, 1.25, 4.75])
        sig = Signal(
            samples=ref[None, :], sample_rate=RATE, data_type="imu_accel", channel_ids=("z",)
        )
        values = analyze_imu(sig, ProcessingParams())["imu_repetitions"].values
        assert values["n_repetitions"] == 3
        np.testing.assert_allclose(values["inter_rep_intervals_s"], [1.0, 3.5])
        intervals = np.array([1.0, 3.5])
        cv = float(np.std(intervals, ddof=1) / np.mean(intervals))
        assert values["regularity"] == pytest.approx(1.0 - cv)

    def test_fewer_than_three_reps_gives_no_regularity(self) -> None:
        # 2 s → seulement 2 pics : un seul intervalle, CV non défini.
        ref = _sine_reference(n_samples=200)
        sig = Signal(
            samples=ref[None, :], sample_rate=RATE, data_type="imu_accel", channel_ids=("z",)
        )
        values = analyze_imu(sig, ProcessingParams())["imu_repetitions"].values
        assert values["n_repetitions"] == 2
        assert values["inter_rep_intervals_s"] == [1.0]
        assert values["regularity"] is None

    def test_orientation_quaternions_to_euler(self) -> None:
        theta = np.pi / 2
        quat = np.array([np.cos(theta / 2), 0.0, 0.0, np.sin(theta / 2)])
        sig = Signal(
            samples=np.repeat(quat[:, None], 50, axis=1),
            sample_rate=RATE,
            data_type="imu_orientation",
            channel_ids=("w", "x", "y", "z"),
        )
        results = analyze_imu(sig, ProcessingParams())
        assert set(results) == {"imu_orientation_euler"}
        eulers = results["imu_orientation_euler"].values
        assert eulers.shape == (3, 50)
        np.testing.assert_allclose(eulers[0], 0.0, atol=1e-12)  # roll
        np.testing.assert_allclose(eulers[1], 0.0, atol=1e-12)  # pitch
        np.testing.assert_allclose(eulers[2], theta, atol=1e-12)  # yaw

    def test_orientation_non_unit_quaternion_normalized(self) -> None:
        theta = np.pi / 2
        quat = np.array([np.cos(theta / 2), 0.0, 0.0, np.sin(theta / 2)]) * 3.0
        sig = Signal(
            samples=np.repeat(quat[:, None], 50, axis=1),
            sample_rate=RATE,
            data_type="imu_orientation",
            channel_ids=("w", "x", "y", "z"),
        )
        eulers = analyze_imu(sig, ProcessingParams())["imu_orientation_euler"].values
        np.testing.assert_allclose(eulers[2], theta, atol=1e-12)

    def test_orientation_wrong_channel_count(self) -> None:
        sig = Signal(samples=np.ones((3, 50)), sample_rate=RATE, data_type="imu_orientation")
        with pytest.raises(SignalError, match="4 canaux"):
            analyze_imu(sig, ProcessingParams())

    def test_unsupported_data_type(self, imu_reps_signal: Signal) -> None:
        emg = Signal(samples=imu_reps_signal.samples, sample_rate=RATE, data_type="emg_raw")
        with pytest.raises(SignalError, match="attend imu_accel"):
            analyze_imu(emg, ProcessingParams())

    def test_unknown_reference_axis(self, imu_reps_signal: Signal) -> None:
        with pytest.raises(SignalError, match="introuvable"):
            analyze_imu(imu_reps_signal, ProcessingParams(imu_reference_axis="w"))

    def test_missing_channel_ids(self) -> None:
        sig = Signal(samples=np.ones((3, 100)), sample_rate=RATE, data_type="imu_accel")
        with pytest.raises(SignalError, match="introuvable"):
            analyze_imu(sig, ProcessingParams())
