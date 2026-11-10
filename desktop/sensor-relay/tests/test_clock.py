"""Tests de l'horloge d'acquisition (P02).

Garanties vérifiées : ancrage UTC sur l'horloge monotone au début du flux,
timestamps calculés arithmétiquement depuis l'ancre (pas de dérive cumulée sur
1 M d'échantillons), coupure = nouveau point d'ancrage explicite via
``reanchor(gap)``, mesure de dérive.
"""

from __future__ import annotations

import time
from datetime import UTC, datetime, timedelta

import pytest

from emg_agent.protocol.clock import AcquisitionClock


def test_rejects_non_positive_rate() -> None:
    with pytest.raises(ValueError, match="sample_rate"):
        AcquisitionClock(0)
    with pytest.raises(ValueError, match="sample_rate"):
        AcquisitionClock(-100.0)


def test_anchor_is_aware_utc_at_stream_start() -> None:
    clock = AcquisitionClock(500.0)
    assert clock.anchor.tzinfo is not None
    age = (datetime.now(UTC) - clock.anchor).total_seconds()
    assert 0 <= age < 1


def test_timestamps_are_arithmetic_from_anchor() -> None:
    clock = AcquisitionClock(100.0)
    anchor = clock.timestamp_for_sample(0)
    for index in (1, 7, 999):
        expected = anchor + timedelta(seconds=index / 100.0)
        assert clock.timestamp_for_sample(index) == expected


def test_one_million_samples_no_cumulative_drift() -> None:
    # 1 kHz pendant 1 M d'échantillons : l'espacement total doit rester exact,
    # car chaque timestamp est ``ancre + index / rate`` (une division), jamais
    # une accumulation d'intervalles qui dériverait.
    clock = AcquisitionClock(1000.0)
    count = 1_000_000
    span = clock.timestamp_for_sample(count - 1) - clock.timestamp_for_sample(0)
    assert span == timedelta(milliseconds=999_999)  # exact : (count-1) pas de 1 ms


def test_negative_index_rejected() -> None:
    with pytest.raises(ValueError, match="négatif"):
        AcquisitionClock(100.0).timestamp_for_sample(-1)


def test_five_second_gap_reflected_in_timestamps() -> None:
    clock = AcquisitionClock(1000.0)  # pas nominal 1 ms
    before = [clock.timestamp_for_sample(i) for i in range(100)]  # échantillons 0..99
    clock.reanchor(5.0)  # coupure de 5 s déclarée explicitement
    after = [clock.timestamp_for_sample(i) for i in range(100, 200)]

    gap_interval = after[0] - before[-1]
    assert gap_interval == timedelta(seconds=5.001)  # 5 s de coupure + 1 pas nominal
    # Le pas nominal est intact après la coupure.
    assert after[1] - after[0] == timedelta(milliseconds=1)


def test_reanchor_accumulates_gaps_and_moves_effective_anchor() -> None:
    clock = AcquisitionClock(1000.0)
    anchor = clock.anchor
    assert clock.effective_anchor == anchor
    clock.reanchor(2.0)
    clock.reanchor(3.0)
    assert clock.effective_anchor - anchor == timedelta(seconds=5.0)
    # Le gap s'applique aux timestamps suivants (ancre + 1 ms + 5 s).
    expected = anchor + timedelta(milliseconds=1) + timedelta(seconds=5.0)
    assert clock.timestamp_for_sample(1) == expected


def test_reanchor_negative_gap_rejected() -> None:
    with pytest.raises(ValueError, match="gap_seconds"):
        AcquisitionClock(100.0).reanchor(-1.0)


def test_drift_is_zero_before_any_sample() -> None:
    assert AcquisitionClock(100.0).drift_seconds() == 0.0


def test_drift_includes_declared_gaps() -> None:
    clock = AcquisitionClock(100.0)  # pas nominal 10 ms
    for index in range(5):
        clock.timestamp_for_sample(index)  # prochain échantillon : t = 50 ms (modèle)
    clock.reanchor(2.0)
    # Modèle : 0.05 s + gap 2.0 s ; temps réel écoulé ≈ 0 juste après reanchor.
    assert abs(clock.drift_seconds() - 2.05) < 0.01


def test_drift_negative_when_sensor_lags() -> None:
    clock = AcquisitionClock(1000.0)  # pas nominal 1 ms
    clock.timestamp_for_sample(0)  # modèle : prochain échantillon à t = 1 ms
    time.sleep(0.02)  # le capteur n'a toujours pas émis : il est en retard
    drift = clock.drift_seconds()
    assert -0.03 < drift < 0.0  # ~= 0.001 - (0.02 + eps)
