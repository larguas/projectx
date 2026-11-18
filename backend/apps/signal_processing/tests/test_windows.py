"""Tests du fenêtrage : durée, recouvrement, fenêtre partielle finale, alignement temps."""

from __future__ import annotations

import numpy as np
import pytest

from apps.signal_processing.engine import SignalError, compute_windows


class TestComputeWindows:
    def test_no_overlap(self) -> None:
        windows = compute_windows(1000, 100.0, 0.5, overlap_ratio=0.0)
        assert len(windows) == 20
        first, last = windows[0], windows[-1]
        assert (first.start_idx, first.end_idx) == (0, 50)
        assert (last.start_idx, last.end_idx) == (950, 1000)
        assert first.t_start == 0.0 and first.t_end == pytest.approx(0.49)
        # Pas constant = durée complète.
        assert all(b.start_idx - a.end_idx == 0 for a, b in zip(windows, windows[1:], strict=False))

    def test_overlap(self) -> None:
        windows = compute_windows(1000, 100.0, 0.5, overlap_ratio=0.5)
        # Pas = 25 échantillons : fenêtres [0..50), [25..75), ..., [950..1000).
        assert windows[0].start_idx == 0
        assert windows[1].start_idx == 25
        assert windows[-1].end_idx == 1000
        assert len(windows) == 39

    def test_partial_tail_included_when_at_least_half(self) -> None:
        # Sans recouvrement : fenêtres [0..50), …, [1000..1050) ; reste = 25 ≥ 50/2.
        windows = compute_windows(1075, 100.0, 0.5, overlap_ratio=0.0)
        assert (windows[-2].start_idx, windows[-2].end_idx) == (1000, 1050)
        assert (windows[-1].start_idx, windows[-1].end_idx) == (1050, 1075)
        assert windows[-1].n_samples == 25

    def test_partial_tail_excluded_when_below_half(self) -> None:
        # Reste = 10 < 50/2 → pas de fenêtre partielle.
        windows = compute_windows(1060, 100.0, 0.5, overlap_ratio=0.0)
        assert windows[-1].end_idx == 1050
        assert len(windows) == 21

    def test_partial_tail_disabled(self) -> None:
        windows = compute_windows(1075, 100.0, 0.5, overlap_ratio=0.0, include_partial_tail=False)
        assert windows[-1].end_idx == 1050
        assert len(windows) == 21

    def test_signal_shorter_than_window(self) -> None:
        assert compute_windows(30, 100.0, 0.5) == []

    def test_times_from_timestamps(self) -> None:
        ts = np.array([10.0, 10.02, 10.04, 10.06, 10.08])
        windows = compute_windows(
            5, 50.0, 0.04, overlap_ratio=0.0, timestamps=ts, include_partial_tail=False
        )
        assert len(windows) == 2
        # Les temps viennent des horodatages (et non de i / sample_rate).
        assert windows[0].t_start == pytest.approx(10.0)
        assert windows[0].t_end == pytest.approx(10.02)
        assert windows[1].t_start == pytest.approx(10.04)
        assert windows[1].t_end == pytest.approx(10.06)

    def test_window_duration_property(self) -> None:
        windows = compute_windows(1000, 100.0, 0.5, overlap_ratio=0.0)
        assert windows[0].duration_s == pytest.approx(0.49)  # entre premier et dernier échantillon

    @pytest.mark.parametrize(
        ("n", "rate", "duration", "overlap"),
        [
            (100, 100.0, 0.0, 0.5),  # durée nulle
            (100, 100.0, 0.5, 1.0),  # recouvrement = 1
            (100, 100.0, 0.5, -0.2),  # recouvrement négatif
            (100, 100.0, 0.001, 0.0),  # fenêtre < 1 échantillon
        ],
    )
    def test_invalid_arguments(self, n: int, rate: float, duration: float, overlap: float) -> None:
        with pytest.raises(SignalError):
            compute_windows(n, rate, duration, overlap_ratio=overlap)
