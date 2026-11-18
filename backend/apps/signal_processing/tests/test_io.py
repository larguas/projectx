"""Tests de l'entrée/sortie : CSV (aller-retour, NaN, horodatages) et npz (2 conventions)."""

from __future__ import annotations

import numpy as np
import pytest

from apps.signal_processing.engine import Signal, SignalError, load_csv, load_npz, write_csv


class TestCsvRoundTrip:
    def test_without_timestamps(self, tmp_path) -> None:
        sig = Signal(
            samples=[[1.0, 2.5, 3.0], [4.0, 5.5, 6.0]],
            sample_rate=100.0,
            data_type="emg_raw",
            units="raw",
            channel_ids=("a", "b"),
        )
        path = tmp_path / "sig.csv"
        write_csv(path, sig, include_timestamps=False)
        loaded = load_csv(path, data_type="emg_raw", sample_rate=100.0)
        np.testing.assert_allclose(loaded.samples, sig.samples)
        assert loaded.channel_ids == ("a", "b")
        assert loaded.timestamps is None

    def test_with_timestamps(self, tmp_path) -> None:
        timestamps = np.array([0.1, 0.2, 0.3])
        sig = Signal(
            samples=np.ones((1, 3)), sample_rate=10.0, data_type="emg_raw", timestamps=timestamps
        )
        path = tmp_path / "sig.csv"
        write_csv(path, sig)  # include_timestamps par défaut : vrai
        assert path.read_text(encoding="utf-8").splitlines()[0] == "timestamp,channel_0"

        loaded = load_csv(path, data_type="emg_raw", sample_rate=10.0)
        np.testing.assert_allclose(loaded.timestamps, timestamps, atol=1e-6)
        assert np.array_equal(loaded.time_axis(), loaded.timestamps)

    def test_default_channel_names_when_missing(self, tmp_path) -> None:
        sig = Signal(samples=np.ones((2, 3)), sample_rate=100.0, data_type="emg_raw")
        path = tmp_path / "sig.csv"
        write_csv(path, sig, include_timestamps=False)
        loaded = load_csv(path, data_type="emg_raw", sample_rate=100.0)
        assert loaded.channel_ids == ("channel_0", "channel_1")

    def test_nan_cells(self, tmp_path) -> None:
        path = tmp_path / "nan.csv"
        path.write_text("ch_0,ch_1\n1.0,\n,2.0\n3.0,4.0\n", encoding="utf-8")
        sig = load_csv(path, data_type="emg_raw", sample_rate=100.0)
        assert sig.samples[0, 0] == pytest.approx(1.0)
        assert np.isnan(sig.samples[0, 1])
        assert np.isnan(sig.samples[1, 0])
        assert sig.samples[1, 1] == pytest.approx(2.0)
        assert sig.samples[0, 2] == pytest.approx(3.0)
        assert sig.samples[1, 2] == pytest.approx(4.0)

    @pytest.mark.parametrize("column", ["time", "t"])
    def test_alternative_timestamp_column_names(self, tmp_path, column: str) -> None:
        path = tmp_path / f"{column}.csv"
        path.write_text(f"{column},ch_0\n0.0,1.0\n0.5,2.0\n", encoding="utf-8")
        sig = load_csv(path, data_type="emg_raw", sample_rate=2.0)
        np.testing.assert_allclose(sig.timestamps, [0.0, 0.5])

    def test_channel_ids_override_header_names(self, tmp_path) -> None:
        path = tmp_path / "sig.csv"
        path.write_text("ch_a,ch_b\n1.0,2.0\n3.0,4.0\n", encoding="utf-8")
        sig = load_csv(path, data_type="emg_raw", sample_rate=100.0, channel_ids=("x", "y"))
        assert sig.channel_ids == ("x", "y")


class TestCsvErrors:
    def test_missing_file(self, tmp_path) -> None:
        with pytest.raises(SignalError, match="impossible d'ouvrir"):
            load_csv(tmp_path / "absent.csv", data_type="emg_raw", sample_rate=100.0)

    def test_empty_file(self, tmp_path) -> None:
        path = tmp_path / "vide.csv"
        path.write_text("", encoding="utf-8")
        with pytest.raises(SignalError, match="fichier vide"):
            load_csv(path, data_type="emg_raw", sample_rate=100.0)

    def test_empty_header(self, tmp_path) -> None:
        path = tmp_path / "header_vide.csv"
        path.write_text(",,\n1.0,2.0\n", encoding="utf-8")
        with pytest.raises(SignalError, match="en-tête vide"):
            load_csv(path, data_type="emg_raw", sample_rate=100.0)

    def test_blank_lines_skipped(self, tmp_path) -> None:
        path = tmp_path / "blank.csv"
        path.write_text("ch_0\n1.0\n\n2.0\n\n", encoding="utf-8")
        sig = load_csv(path, data_type="emg_raw", sample_rate=100.0)
        np.testing.assert_allclose(sig.samples[0], [1.0, 2.0])

    def test_header_only(self, tmp_path) -> None:
        path = tmp_path / "header.csv"
        path.write_text("ch_0,ch_1\n", encoding="utf-8")
        with pytest.raises(SignalError, match="aucune ligne de données"):
            load_csv(path, data_type="emg_raw", sample_rate=100.0)

    def test_no_channel_column(self, tmp_path) -> None:
        path = tmp_path / "ts_only.csv"
        path.write_text("timestamp\n0.0\n0.5\n", encoding="utf-8")
        with pytest.raises(SignalError, match="aucune colonne de canal"):
            load_csv(path, data_type="emg_raw", sample_rate=2.0)

    def test_non_numeric_value(self, tmp_path) -> None:
        path = tmp_path / "bad.csv"
        path.write_text("ch_0\n1.0\nabc\n", encoding="utf-8")
        with pytest.raises(SignalError, match="valeur non numérique"):
            load_csv(path, data_type="emg_raw", sample_rate=100.0)

    def test_wrong_row_length(self, tmp_path) -> None:
        path = tmp_path / "short.csv"
        path.write_text("ch_0,ch_1\n1.0\n", encoding="utf-8")
        with pytest.raises(SignalError, match="attendu 2"):
            load_csv(path, data_type="emg_raw", sample_rate=100.0)

    def test_timestamps_not_strictly_increasing(self, tmp_path) -> None:
        path = tmp_path / "ts.csv"
        path.write_text("timestamp,ch_0\n0.5,1.0\n0.2,2.0\n", encoding="utf-8")
        with pytest.raises(SignalError, match="strictement croissante"):
            load_csv(path, data_type="emg_raw", sample_rate=2.0)


class TestLoadNpz:
    def test_short_prefix_convention_fixture(self, data_dir) -> None:
        # Convention raccourcie des fixtures : emg_raw → emg_sample_rate, imu_accel → imu_axis_ids.
        signals = load_npz(data_dir / "sample_emg_imu.npz")
        assert set(signals) == {"emg_raw", "imu_accel"}

        emg = signals["emg_raw"]
        assert emg.samples.shape == (4, 1000)
        assert emg.sample_rate == pytest.approx(500.0)
        assert emg.units == "raw"
        assert emg.channel_ids == ("ch_01", "ch_02", "ch_03", "ch_04")

        accel = signals["imu_accel"]
        assert accel.samples.shape == (3, 200)
        assert accel.sample_rate == pytest.approx(100.0)
        assert accel.units == "m/s^2"
        assert accel.channel_ids == ("x", "y", "z")

    def test_full_key_convention(self, tmp_path) -> None:
        # Convention complète (fichiers consolidés f. 07) : clés K + K_<métadonnée>.
        path = tmp_path / "full.npz"
        np.savez(
            path,
            emg_raw=np.ones((2, 10)),
            emg_raw_sample_rate=np.array(500.0),
            emg_raw_units=np.array("mV"),
            emg_raw_channel_ids=np.array(["c1", "c2"]),
            emg_raw_timestamps=np.arange(10) / 500.0,
        )
        signals = load_npz(path)
        # Les clés de métadonnées ne sont jamais interprétées comme des signaux.
        assert set(signals) == {"emg_raw"}
        sig = signals["emg_raw"]
        assert sig.sample_rate == pytest.approx(500.0)
        assert sig.units == "mV"
        assert sig.channel_ids == ("c1", "c2")
        np.testing.assert_allclose(sig.timestamps, np.arange(10) / 500.0)

    def test_full_key_takes_precedence_over_short_prefix(self, tmp_path) -> None:
        path = tmp_path / "both.npz"
        np.savez(
            path,
            emg_raw=np.ones((1, 5)),
            emg_raw_sample_rate=np.array(100.0),
            emg_sample_rate=np.array(200.0),
        )
        signals = load_npz(path)
        assert signals["emg_raw"].sample_rate == pytest.approx(100.0)

    def test_no_signal_rejected(self, tmp_path) -> None:
        path = tmp_path / "empty.npz"
        np.savez(path, foo=np.ones(3))
        with pytest.raises(SignalError, match="aucun signal reconnu"):
            load_npz(path)

    def test_1d_array_rejected(self, tmp_path) -> None:
        path = tmp_path / "bad.npz"
        np.savez(path, emg_raw=np.ones(10), emg_raw_sample_rate=np.array(500.0))
        with pytest.raises(SignalError, match="doit être 2D"):
            load_npz(path)

    def test_missing_file(self, tmp_path) -> None:
        with pytest.raises(SignalError, match="impossible d'ouvrir"):
            load_npz(tmp_path / "absent.npz")
