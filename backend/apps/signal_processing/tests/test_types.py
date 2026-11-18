"""Tests des types : Signal, ProcessingParams, FeatureResult, ALGORITHM_VERSION."""

from __future__ import annotations

import json
import re

import numpy as np
import pytest

from apps.signal_processing.engine import (
    ALGORITHM_VERSION,
    FeatureResult,
    ProcessingParams,
    Signal,
    SignalError,
)


class TestAlgorithmVersion:
    def test_semver(self) -> None:
        assert re.fullmatch(r"\d+\.\d+\.\d+", ALGORITHM_VERSION)


class TestSignal:
    def test_valid_and_normalization(self) -> None:
        samples = np.arange(6, dtype=np.int32).reshape(2, 3)
        sig = Signal(
            samples=samples, sample_rate=100.0, data_type="emg_raw", channel_ids=["a", "b"]
        )
        assert sig.samples.dtype == np.float64
        assert sig.n_channels == 2
        assert sig.n_samples == 3
        assert sig.channel_ids == ("a", "b")

    def test_list_input(self) -> None:
        sig = Signal(samples=[[1.0, 2.0], [3.0, 4.0]], sample_rate=50.0, data_type="imu_gyro")
        assert sig.samples.shape == (2, 2)

    def test_duration_and_time_axis(self) -> None:
        sig = Signal(samples=np.ones((1, 10)), sample_rate=10.0, data_type="emg_raw")
        assert sig.duration_s == pytest.approx(0.9)
        axis = sig.time_axis()
        assert axis[0] == 0.0 and axis[-1] == pytest.approx(0.9)

    def test_duration_with_timestamps(self) -> None:
        ts = np.array([10.0, 10.5, 12.0])
        sig = Signal(samples=np.ones((1, 3)), sample_rate=2.0, data_type="emg_raw", timestamps=ts)
        assert sig.duration_s == pytest.approx(2.0)
        np.testing.assert_array_equal(sig.time_axis(), ts)

    def test_single_sample_duration_zero(self) -> None:
        sig = Signal(samples=np.ones((1, 1)), sample_rate=10.0, data_type="emg_raw")
        assert sig.duration_s == 0.0

    def test_calibration_copied_not_shared(self) -> None:
        calib = {"gain": 2.0}
        sig = Signal(
            samples=np.ones((1, 4)), sample_rate=10.0, data_type="emg_raw", calibration=calib
        )
        calib["gain"] = 99.0
        assert sig.calibration == {"gain": 2.0}

    def test_metadata(self) -> None:
        sig = Signal(
            samples=np.ones((3, 8)),
            sample_rate=100.0,
            data_type="imu_accel",
            units="mg",
            channel_ids=("x", "y", "z"),
        )
        meta = sig.metadata
        assert meta["data_type"] == "imu_accel"
        assert meta["units"] == "mg"
        assert meta["channel_ids"] == ["x", "y", "z"]
        assert meta["n_channels"] == 3
        assert meta["n_samples"] == 8
        assert meta["has_timestamps"] is False

    @pytest.mark.parametrize(
        ("samples", "message"),
        [
            (np.ones(10), "2D"),  # 1D
            (np.ones((2, 3, 4)), "2D"),  # 3D
            (np.ones((2, 0)), "zéro échantillon"),
        ],
    )
    def test_bad_samples_shape(self, samples: np.ndarray, message: str) -> None:
        with pytest.raises(SignalError, match=message):
            Signal(samples=samples, sample_rate=100.0, data_type="emg_raw")

    @pytest.mark.parametrize("rate", [0.0, -50.0, float("nan"), float("inf")])
    def test_bad_sample_rate(self, rate: float) -> None:
        with pytest.raises(SignalError, match="sample_rate"):
            Signal(samples=np.ones((1, 4)), sample_rate=rate, data_type="emg_raw")

    @pytest.mark.parametrize("data_type", ["", "   ", None])
    def test_bad_data_type(self, data_type: object) -> None:
        with pytest.raises(SignalError, match="data_type"):
            Signal(samples=np.ones((1, 4)), sample_rate=10.0, data_type=data_type)

    def test_channel_ids_length_mismatch(self) -> None:
        with pytest.raises(SignalError, match="channel_ids"):
            Signal(
                samples=np.ones((2, 4)), sample_rate=10.0, data_type="emg_raw", channel_ids=("a",)
            )

    @pytest.mark.parametrize(
        "timestamps",
        [
            np.array([0.0, 0.5]),  # trop courte
            np.array([0.0, 0.5, 1.0, 1.5]),  # trop longue
            np.array([0.0, 0.5, 0.5]),  # non strictement croissante (égale)
            np.array([0.0, 0.5, 0.4]),  # décroissante
        ],
    )
    def test_bad_timestamps(self, timestamps: np.ndarray) -> None:
        with pytest.raises(SignalError, match="timestamps"):
            Signal(
                samples=np.ones((1, 3)), sample_rate=2.0, data_type="emg_raw", timestamps=timestamps
            )


class TestProcessingParams:
    def test_defaults_serialization_roundtrip(self) -> None:
        p = ProcessingParams()
        assert p.from_dict(p.to_dict()) == p

    def test_json_roundtrip(self) -> None:
        p = ProcessingParams(
            bandpass_low_hz=30.0, notch_enabled=True, saturation_range=(-100.0, 100.0)
        )
        restored = ProcessingParams.from_json(p.to_json())
        assert restored == p
        assert restored.saturation_range == (-100.0, 100.0)

    def test_from_dict_normalizes_list_to_tuple(self) -> None:
        p = ProcessingParams.from_dict({"saturation_range": [-5.0, 5.0]})
        assert p.saturation_range == (-5.0, 5.0)

    def test_unknown_key_rejected(self) -> None:
        with pytest.raises(SignalError, match="inconnus"):
            ProcessingParams.from_dict({"bandpass_low_hz": 10.0, "nope": 1})

    @pytest.mark.parametrize(
        ("kwargs", "message"),
        [
            ({"bandpass_low_hz": 300.0}, "passe-bande invalide"),  # low > high (défaut 200)
            ({"bandpass_high_hz": 10.0}, "passe-bande invalide"),  # high < low
            ({"bandpass_low_hz": 0.0}, "passe-bande invalide"),
            ({"bandpass_order": 0}, "bandpass_order"),
            ({"bandpass_order": "4"}, "bandpass_order"),
            ({"notch_freq_hz": 0.0}, "notch_freq_hz"),
            ({"notch_q": 0.5}, "notch_q"),
            ({"envelope_method": "moyenne"}, "envelope_method"),
            ({"envelope_window_s": 0.0}, "envelope_window_s"),
            ({"window_duration_s": -1.0}, "window_duration_s"),
            ({"window_overlap_ratio": 1.0}, "window_overlap_ratio"),
            ({"window_overlap_ratio": -0.1}, "window_overlap_ratio"),
            ({"activation_baseline_s": 0.0}, "activation_baseline_s"),
            ({"activation_k_sigma": -0.5}, "activation_k_sigma"),
            ({"activation_min_duration_s": -0.1}, "activation_min_duration_s"),
            ({"mvc_value": 0.0}, "mvc_value"),
            ({"mvc_value": float("nan")}, "mvc_value"),
            ({"saturation_range": (5.0, 2.0)}, "saturation_range"),
            ({"sample_rate_tolerance": -0.1}, "sample_rate_tolerance"),
            ({"max_gap_factor": 0.5}, "max_gap_factor"),
            ({"imu_reference_axis": ""}, "imu_reference_axis"),
            ({"rep_min_distance_s": 0.0}, "rep_min_distance_s"),
            ({"rep_prominence_factor": -1.0}, "rep_prominence_factor"),
            ({"rep_mode": "sommet"}, "rep_mode"),
        ],
    )
    def test_invalid_params(self, kwargs: dict, message: str) -> None:
        with pytest.raises(SignalError, match=message):
            ProcessingParams(**kwargs)


class TestFeatureResult:
    def _result(self) -> FeatureResult:
        return FeatureResult(
            name="test",
            values={"a": np.array([1.0, 2.0]), "n": 3, "phases": [[0.1, 0.4]]},
            times=np.array([0.0, 0.5]),
            sample_rate=100.0,
            input_metadata={"data_type": "emg_raw"},
            notes=("note",),
        )

    def test_to_dict_jsonable(self) -> None:
        d = self._result().to_dict()
        json.dumps(d)  # ne doit pas lever
        assert d["values"]["a"] == [1.0, 2.0]
        assert d["values"]["phases"] == [[0.1, 0.4]]
        assert d["times"] == [0.0, 0.5]
        assert d["notes"] == ["note"]

    def test_to_dict_single_array(self) -> None:
        result = FeatureResult(name="t", values=np.array([[1.0, 2.0]]))
        assert result.to_dict()["values"] == [[1.0, 2.0]]

    def test_to_json_with_numpy_scalars(self) -> None:
        result = FeatureResult(name="t", values={"f": np.float64(1.5), "i": np.int64(2)})
        payload = json.loads(result.to_json())
        assert payload["values"] == {"f": 1.5, "i": 2}

    def test_to_dict_rejects_unserializable_value(self) -> None:
        result = FeatureResult(name="t", values={"a": object()})
        with pytest.raises(SignalError, match="non sérialisable"):
            result.to_dict()

    def test_save_load_npz_roundtrip(self, tmp_path) -> None:
        path = tmp_path / "result.npz"
        self._result().save_npz(path)
        loaded = FeatureResult.load_npz(path)
        assert loaded.name == "test"
        assert loaded.algorithm_version == ALGORITHM_VERSION
        assert loaded.sample_rate == 100.0
        np.testing.assert_array_equal(loaded.values["a"], [1.0, 2.0])
        assert loaded.values["n"] == 3
        assert loaded.values["phases"] == [[0.1, 0.4]]
        np.testing.assert_array_equal(loaded.times, [0.0, 0.5])

    def test_save_load_npz_single_array(self, tmp_path) -> None:
        path = tmp_path / "result.npz"
        result = FeatureResult(name="t", values=np.array([1.0, 2.0]), sample_rate=None)
        result.save_npz(path)
        loaded = FeatureResult.load_npz(path)
        np.testing.assert_array_equal(loaded.values, [1.0, 2.0])
        assert loaded.sample_rate is None

    def test_save_npz_rejects_unserializable_values(self, tmp_path) -> None:
        result = FeatureResult(name="t", values=object())
        with pytest.raises(SignalError, match="ndarray ou un dict"):
            result.save_npz(tmp_path / "x.npz")

    def test_load_npz_without_values_fails(self, tmp_path) -> None:
        path = tmp_path / "empty.npz"
        np.savez(
            path,
            _name=np.array("t"),
            _algorithm_version=np.array(ALGORITHM_VERSION),
            _params_json=np.array("{}"),
            _input_metadata_json=np.array("{}"),
            _sample_rate=np.array(-1.0),
        )
        with pytest.raises(SignalError, match="aucun value stocké"):
            FeatureResult.load_npz(path)
