"""Fixtures partagées des tests du moteur de traitement du signal (feature 08).

Signaux synthétiques déterministes (seed fixée) : sinus connus pour valider les
fréquences/RMS, bruit blanc, bursts d'activation, IMU avec répétitions.
"""

from __future__ import annotations

from pathlib import Path

import numpy as np
import pytest

from apps.signal_processing.engine import ProcessingParams, Signal

SEED = 20261118


@pytest.fixture
def data_dir() -> Path:
    """Fixtures partagées du dépôt (``backend/tests/data/``)."""
    return Path(__file__).resolve().parents[3] / "tests" / "data"


@pytest.fixture
def rng() -> np.random.Generator:
    return np.random.default_rng(SEED)


@pytest.fixture
def params() -> ProcessingParams:
    return ProcessingParams()


@pytest.fixture
def emg_burst_signal(rng: np.random.Generator) -> Signal:
    """EMG brut 2 s @ 500 Hz, 2 canaux : bruit de fond σ=3 + burst ×8 (0,6–1,4 s).

    Le burst est du bruit amplifié et modulé à ~15 Hz (sans composante DC) —
    forme attendue d'un EMG suraléatoire brut, dans la bande passe. Il démarre
    après la baseline par défaut de 0,5 s pour que l'activation soit détectable.
    """
    rate = 500.0
    n = int(2.0 * rate)
    t = np.arange(n) / rate
    noise = rng.standard_normal((2, n)) * 3.0
    active = (t >= 0.6) & (t < 1.4)
    modulation = 1.0 + 0.5 * np.sin(2.0 * np.pi * 15.0 * t)
    samples = np.where(active[None, :], noise * 8.0 * modulation, noise)
    return Signal(
        samples=samples,
        sample_rate=rate,
        data_type="emg_raw",
        units="raw",
        channel_ids=("ch_01", "ch_02"),
    )


@pytest.fixture
def emg_sine_signal() -> Signal:
    """Sinus pur A=2, f=25 Hz @ 500 Hz, 2 s (60 cycles) — valeurs exactes connues.

    25 Hz donne une période de 20 échantillons : les zéros et le pic tombent sur
    des échantillons, ce qui rend RMS/peak/ZC exactement vérifiables.
    """
    rate = 500.0
    n = int(2.0 * rate)
    t = np.arange(n) / rate
    x = 2.0 * np.sin(2.0 * np.pi * 25.0 * t)
    return Signal(samples=x[None, :], sample_rate=rate, data_type="emg_raw", units="raw")


@pytest.fixture
def imu_reps_signal() -> Signal:
    """Accéléromètre 3 axes, 5 s @ 100 Hz : oscillation sinusoïdale de 5 cycles sur z."""
    rate = 100.0
    n = int(5.0 * rate)
    t = np.arange(n) / rate
    samples = np.zeros((3, n))
    samples[2] = np.sin(2.0 * np.pi * 1.0 * t)  # 5 cycles → 5 pics à t=0,25+ k
    return Signal(
        samples=samples, sample_rate=rate, data_type="imu_accel", channel_ids=("x", "y", "z")
    )
