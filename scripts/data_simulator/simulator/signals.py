"""Génération de signaux synthétiques EMG / IMU réalistes (feature 07).

EMG : bruit de base gaussien + bursts d'activation (fenêtres actives/inactives)
avec enveloppe modulée — l'amplitude et le spectre ressemblent à un signal
suraléatoire brut non rectifié, en unités ``raw``.

IMU : accéléromètre 3 axes avec « répétitions » (un effort sinusoïdal par
période de rep) + bruit ; gyroscope 3 axes avec rotation modeste pendant
l'effort. Unités ``mg`` / ``mdps``.

Tout est déterministe pour un ``numpy.random.Generator`` donné (``--seed``).
"""

from __future__ import annotations

import numpy as np


def generate_emg(
    n_samples: int,
    rate_hz: float,
    n_channels: int,
    rng: np.random.Generator,
    *,
    burst_period_s: float = 2.0,
    active_fraction: float = 0.75,
    base_sigma: float = 3.0,
    burst_gain: float = 8.0,
) -> np.ndarray:
    """Matrice ``(n_channels, n_samples)`` de EMG synthétique (unités ``raw``).

    - bruit de base gaussien σ=``base_sigma`` sur tout le signal ;
    - bursts : fenêtre de ``burst_period_s`` dont ``active_fraction`` est active
      — pendant l'activité, le bruit est amplifié par ``burst_gain`` et modulé
      par une enveloppe à ~15 Hz (fréquence d'unités motrices).
    Chaque canal a son propre décalage de phase d'activation.
    """
    t = np.arange(n_samples) / rate_hz
    period = max(burst_period_s, 1e-9)
    signal = np.empty((n_channels, n_samples), dtype=np.float64)
    for channel in range(n_channels):
        noise = rng.standard_normal(n_samples) * base_sigma
        phase = rng.uniform(0.0, period)
        cycle = (t + phase) % period
        active = cycle < period * active_fraction
        envelope = 1.0 + 0.5 * np.sin(2.0 * np.pi * 15.0 * t + channel)
        burst = noise * burst_gain * envelope
        signal[channel] = np.where(active, burst, noise)
    return signal


def generate_imu(
    n_samples: int,
    rate_hz: float,
    rng: np.random.Generator,
    *,
    rep_period_s: float = 2.0,
    effort_fraction: float = 0.6,
    accel_amplitude_mg: float = 150.0,
    gyro_amplitude_mdps: float = 40.0,
) -> tuple[np.ndarray, np.ndarray]:
    """Accéléromètre et gyroscope ``(3, n_samples)`` avec répétitions.

    Chaque « rep » dure ``rep_period_s`` ; pendant ``effort_fraction`` de la
    période, l'axe X (principal) suit une demi-sinusoïdale d'amplitude
    ``accel_amplitude_mg`` (l'effort), les axes Y/Z restent au bruit. Le gyroscope
    tourne modestement sur Z pendant l'effort. Unités ``mg`` / ``mdps``.
    """
    t = np.arange(n_samples) / rate_hz
    period = max(rep_period_s, 1e-9)
    cycle = t % period
    active = cycle < period * effort_fraction
    # Demi-sinusoïdale positive sur la phase active (montée + descente de l'effort).
    phase_in_effort = cycle / (period * effort_fraction)
    accel_pattern = np.where(active, np.sin(np.pi * phase_in_effort), 0.0)

    accel = rng.standard_normal((3, n_samples)) * 2.0  # bruit ~2 mg
    accel[0] += accel_amplitude_mg * accel_pattern
    gyro = rng.standard_normal((3, n_samples)) * 1.0  # bruit ~1 mdps
    gyro[2] += gyro_amplitude_mdps * np.where(active, 0.5 + 0.5 * np.sin(2 * np.pi * t), 0.0)
    return accel, gyro


def chunk_matrix(matrix: np.ndarray, n_per_chunk: int) -> list[np.ndarray]:
    """Découpe ``(n_channels, n_samples)`` en fenêtres consécutives (le reste est ignoré)."""
    n_full = (matrix.shape[1] // n_per_chunk) * n_per_chunk
    return [matrix[:, start : start + n_per_chunk] for start in range(0, n_full, n_per_chunk)]
