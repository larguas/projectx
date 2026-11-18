"""Traitement IMU de base : normes, répétitions, phases, orientation.

- Norme de l'accélération (``imu_accel``) et vitesse angulaire (``imu_gyro``) ;
- Détection de répétitions par pics/creux sur un axe de référence configurable
  (paramètres ``rep_*`` de :class:`ProcessingParams`) ;
- Segmentation des phases montée/descente entre extrêmes alternés, durées et
  régularité (variabilité inter-répétitions : coefficient de variation) ;
- Orientation **uniquement si fournie par le capteur** (``imu_orientation``,
  quaternions 4 canaux w/x/y/z → angles d'Euler) ; sinon rien n'est calculé.
"""

from __future__ import annotations

import numpy as np
from scipy import signal

from .types import (
    ALGORITHM_VERSION,
    IMU_ACCEL,
    IMU_GYRO,
    IMU_ORIENTATION,
    FeatureResult,
    ProcessingParams,
    Signal,
    SignalError,
)


def acceleration_norm(signal_data: Signal) -> np.ndarray:
    """Norme euclidienne de l'accélération par échantillon (unités du signal)."""
    return np.linalg.norm(signal_data.samples, axis=0)


def angular_speed(gyro: Signal) -> np.ndarray:
    """Vitesse angulaire (norme du gyroscope) par échantillon (unités du signal)."""
    return np.linalg.norm(gyro.samples, axis=0)


def detect_repetitions(
    reference: np.ndarray,
    sample_rate: float,
    *,
    min_distance_s: float = 0.5,
    prominence_factor: float = 1.0,
    mode: str = "peak",
) -> np.ndarray:
    """Indices des pics (ou creux) du signal de référence.

    Prominence exigée = ``prominence_factor × écart-type(référence)`` ; distance
    minimale entre deux extrêmes = ``min_distance_s``. Retourne un ndarray d'indices
    (triés, vides si aucun extremum ne satisfait les critères).
    """
    if reference.ndim != 1:
        raise SignalError(f"reference doit être 1D, reçu ndim={reference.ndim}")
    if mode not in ("peak", "valley"):
        raise SignalError(f"mode inconnu : {mode!r} (attendu 'peak' ou 'valley')")

    target = -reference if mode == "valley" else reference
    distance = max(1, int(round(min_distance_s * sample_rate)))
    std = float(np.std(reference))
    prominence = prominence_factor * std if std > 0 else None
    kwargs: dict = {"distance": distance}
    if prominence is not None and prominence > 0:
        kwargs["prominence"] = prominence
    return signal.find_peaks(target, **kwargs)[0]


def segment_phases(
    reference: np.ndarray,
    sample_rate: float,
    peaks_idx: np.ndarray,
    valleys_idx: np.ndarray,
) -> list[dict]:
    """Phases montée/descente entre extrêmes alternés (triés par temps).

    Une phase ``"up"`` va d'un creux à un pic suivant ; ``"down"`` d'un pic à un
    creux suivant. Paires d'extrêmes du même type consécutives : ignorées (ne
    définissent pas une phase complète).
    """
    extrema = sorted(
        [(int(i), "peak") for i in peaks_idx] + [(int(i), "valley") for i in valleys_idx]
    )
    phases: list[dict] = []
    # strict=False volontaire : on compare chaque extrême au suivant (listes décalées).
    for (i0, kind0), (i1, kind1) in zip(extrema, extrema[1:], strict=False):
        if kind0 == kind1:
            continue
        phase_type = "up" if kind0 == "valley" else "down"
        phases.append(
            {
                "type": phase_type,
                "t_start": i0 / sample_rate,
                "t_end": i1 / sample_rate,
                "duration_s": (i1 - i0) / sample_rate,
            }
        )
    return phases


def analyze_imu(signal_data: Signal, params: ProcessingParams) -> dict[str, FeatureResult]:
    """Analyse IMU complète : normes + répétitions/phases (+ orientation si fournie)."""
    meta = signal_data.metadata
    base = dict(
        algorithm_version=ALGORITHM_VERSION,
        params=params.to_dict(),
        sample_rate=signal_data.sample_rate,
        input_metadata=meta,
    )

    if signal_data.data_type == IMU_ORIENTATION:
        return {"imu_orientation_euler": _orientation_result(signal_data, base)}

    if signal_data.data_type == IMU_ACCEL:
        norm = acceleration_norm(signal_data)
        times = signal_data.time_axis()
        results: dict[str, FeatureResult] = {
            "imu_accel_norm": FeatureResult(name="imu_accel_norm", values=norm, times=times, **base)
        }
    elif signal_data.data_type == IMU_GYRO:
        speed = angular_speed(signal_data)
        times = signal_data.time_axis()
        results = {
            "imu_angular_speed": FeatureResult(
                name="imu_angular_speed", values=speed, times=times, **base
            )
        }
    else:
        raise SignalError(
            f"analyze_imu attend imu_accel, imu_gyro ou imu_orientation, reçu {signal_data.data_type!r}"
        )

    reference = _reference_channel(signal_data, params.imu_reference_axis)
    rate = signal_data.sample_rate
    peaks_idx = detect_repetitions(
        reference,
        rate,
        min_distance_s=params.rep_min_distance_s,
        prominence_factor=params.rep_prominence_factor,
        mode=params.rep_mode,
    )
    valleys_idx = detect_repetitions(
        reference,
        rate,
        min_distance_s=params.rep_min_distance_s,
        prominence_factor=params.rep_prominence_factor,
        mode="valley" if params.rep_mode == "peak" else "peak",
    )

    phases = segment_phases(reference, rate, peaks_idx, valleys_idx)
    values: dict = {
        "reference_axis": params.imu_reference_axis,
        "rep_mode": params.rep_mode,
        "n_repetitions": int(peaks_idx.size),
        "repetition_times": [float(t) for t in peaks_idx / rate],
        "phases": phases,
        "phase_duration_mean_s": _mean_phase_durations(phases),
    }

    # Régularité : variabilité des intervalles inter-répétitions (pic à pic ou creux à creux).
    anchor = peaks_idx if params.rep_mode == "peak" else valleys_idx
    intervals: list[float] = []
    regularity: float | None = None
    if anchor.size >= 2:
        deltas = np.diff(anchor) / rate
        intervals = [float(d) for d in deltas]
        # Le CV (ddof=1) exige au moins deux intervalles.
        if len(intervals) >= 2:
            mean_interval = float(np.mean(deltas))
            if mean_interval > 0:
                cv = float(np.std(deltas, ddof=1) / mean_interval)
                regularity = 1.0 - min(1.0, cv)  # cv=0 → 1.0 (parfaitement régulier)
    values["inter_rep_intervals_s"] = intervals
    values["regularity"] = regularity

    results["imu_repetitions"] = FeatureResult(name="imu_repetitions", values=values, **base)
    return results


def _reference_channel(signal_data: Signal, axis: str) -> np.ndarray:
    ids = signal_data.channel_ids
    if ids is None or axis not in ids:
        available = (
            list(ids) if ids is not None else f"<{signal_data.n_channels} canaux sans identifiants>"
        )
        raise SignalError(f"axe de référence {axis!r} introuvable ; axes disponibles : {available}")
    return signal_data.samples[ids.index(axis)]


def _mean_phase_durations(phases: list[dict]) -> dict[str, float]:
    means: dict[str, float] = {}
    for phase_type in ("up", "down"):
        durations = [p["duration_s"] for p in phases if p["type"] == phase_type]
        if durations:
            means[phase_type] = float(np.mean(durations))
    return means


def _orientation_result(signal_data: Signal, base: dict) -> FeatureResult:
    """Quaternions (w, x, y, z — 4 canaux) → angles d'Euler roll/pitch/yaw (rad)."""
    if signal_data.n_channels != 4:
        raise SignalError(
            f"imu_orientation attend 4 canaux (quaternion w/x/y/z), reçu {signal_data.n_channels}"
        )
    quat = signal_data.samples / np.linalg.norm(signal_data.samples, axis=0, keepdims=True)
    w, x, y, z = quat[0], quat[1], quat[2], quat[3]
    roll = np.arctan2(2.0 * (w * x + y * z), 1.0 - 2.0 * (x**2 + y**2))
    pitch = np.arcsin(np.clip(2.0 * (w * y - z * x), -1.0, 1.0))
    yaw = np.arctan2(2.0 * (w * z + x * y), 1.0 - 2.0 * (y**2 + z**2))
    eulers = np.vstack([roll, pitch, yaw])
    return FeatureResult(
        name="imu_orientation_euler", values=eulers, times=signal_data.time_axis(), **base
    )
