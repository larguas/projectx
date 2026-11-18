"""Pipeline : enchaîne qualité → prétraitement → features selon le ``data_type``.

Règle structurante : **les étapes s'adaptent au type de signal** — un signal déjà
rectifié ou enveloppé n'est jamais re-filtré, et les features inadaptées à son état
sont remplacées par NaN avec une note explicite (jamais de traitement « automatique »
identique pour tous les types).

``run(signal, params)`` retourne un :class:`PipelineResult` : rapport de qualité,
résultats tracés (:class:`FeatureResult`), signaux intermédiaires, paramètres
utilisés et version des algorithmes — tout ce qu'il faut pour la reproductibilité.
"""

from __future__ import annotations

import json
from dataclasses import dataclass
from typing import Any

import numpy as np

from .features_emg import (
    AMPLITUDE_FEATURES,
    FEATURE_NAMES,
    compute_windowed_features,
    detect_activation,
)
from .imu import analyze_imu
from .preprocessing import bandpass_filter, envelope, notch_filter
from .quality import QualityReport, assess_quality
from .types import (
    ALGORITHM_VERSION,
    EMG_ENVELOPE,
    EMG_RAW,
    EMG_RECTIFIED,
    IMU_ACCEL,
    IMU_GYRO,
    IMU_ORIENTATION,
    FeatureResult,
    ProcessingParams,
    Signal,
    SignalError,
)
from .windows import compute_windows

#: Types pris en charge par le pipeline (autres types → erreur explicite).
SUPPORTED_DATA_TYPES: frozenset[str] = frozenset(
    {EMG_RAW, EMG_RECTIFIED, EMG_ENVELOPE, IMU_ACCEL, IMU_GYRO, IMU_ORIENTATION}
)

#: Features calculées selon l'état du signal EMG (les autres → NaN + note).
_ALLOWED_FEATURES: dict[str, frozenset[str]] = {
    EMG_RAW: frozenset(FEATURE_NAMES),
    EMG_RECTIFIED: AMPLITUDE_FEATURES,
    EMG_ENVELOPE: frozenset({"rms", "mav", "peak"}),
}


@dataclass(frozen=True)
class PipelineResult:
    """Résultat complet d'un passage en pipeline : résultats + paramètres utilisés."""

    quality: QualityReport
    results: dict[str, FeatureResult]
    intermediates: dict[str, Signal]
    params: ProcessingParams
    algorithm_version: str
    input_metadata: dict[str, Any]

    def to_dict(self) -> dict[str, Any]:
        return {
            "algorithm_version": self.algorithm_version,
            "quality": self.quality.to_dict(),
            "results": {name: result.to_dict() for name, result in self.results.items()},
            "intermediates": {name: sig.metadata for name, sig in self.intermediates.items()},
            "params": self.params.to_dict(),
            "input_metadata": dict(self.input_metadata),
        }

    def to_json(self, **kwargs: Any) -> str:
        return json.dumps(self.to_dict(), **kwargs)


def run(signal: Signal, params: ProcessingParams | None = None) -> PipelineResult:
    """Exécute le pipeline adapté au ``data_type`` de ``signal``.

    Lève :class:`SignalError` si le type n'est pas pris en charge ou si le signal
    est trop court pour la fenêtre demandée.
    """
    if params is None:
        params = ProcessingParams()

    quality = assess_quality(signal, params)
    metadata = signal.metadata
    data_type = signal.data_type

    if data_type in (EMG_RAW, EMG_RECTIFIED, EMG_ENVELOPE):
        results, intermediates = _run_emg(signal, params)
    elif data_type in (IMU_ACCEL, IMU_GYRO, IMU_ORIENTATION):
        results = analyze_imu(signal, params)
        intermediates = {}
    else:
        raise SignalError(
            f"data_type {data_type!r} non pris en charge par le pipeline ; "
            f"types supportés : {sorted(SUPPORTED_DATA_TYPES)}"
        )

    return PipelineResult(
        quality=quality,
        results=results,
        intermediates=intermediates,
        params=params,
        algorithm_version=ALGORITHM_VERSION,
        input_metadata=metadata,
    )


def _run_emg(
    signal: Signal, params: ProcessingParams
) -> tuple[dict[str, FeatureResult], dict[str, Signal]]:
    """Chaîne EMG adaptée à l'état du signal (brut / rectifié / enveloppe)."""
    x = signal.samples
    rate = signal.sample_rate
    intermediates: dict[str, Signal] = {}
    notes: list[str] = []

    if signal.data_type == EMG_RAW:
        if params.bandpass_enabled:
            x = bandpass_filter(
                x, rate, params.bandpass_low_hz, params.bandpass_high_hz, params.bandpass_order
            )
        if params.notch_enabled:
            x = notch_filter(x, rate, params.notch_freq_hz, params.notch_q)
        intermediates["emg_filtered"] = _with_type(signal, x, EMG_RAW)
    elif signal.data_type == EMG_RECTIFIED:
        notes.append(
            "signal déjà rectifié : passe-bande/notch non appliqués ; features spectrales "
            "(mean_freq, median_freq, zero_crossing_rate, waveform_length) remplies de NaN"
        )
    else:  # EMG_ENVELOPE
        notes.append(
            "signal déjà enveloppé : filtres non appliqués ; seules les features d'amplitude "
            "(rms, mav, peak) et l'activation sont calculées"
        )

    windows = compute_windows(
        signal.n_samples,
        rate,
        params.window_duration_s,
        params.window_overlap_ratio,
        params.include_partial_tail,
        signal.timestamps,
    )
    if not windows:
        raise SignalError(
            f"signal trop court ({signal.n_samples} échantillons) pour une fenêtre de "
            f"{params.window_duration_s} s à {rate:g} Hz ; réduisez window_duration_s"
        )
    window_times = np.array([w.t_start for w in windows], dtype=np.float64)

    features, feature_notes = compute_windowed_features(
        x, rate, windows, allowed=_ALLOWED_FEATURES[signal.data_type], mvc_value=params.mvc_value
    )
    notes.extend(feature_notes)

    results: dict[str, FeatureResult] = {
        "emg_features": FeatureResult(
            name="emg_features",
            values=features,
            times=window_times,
            algorithm_version=ALGORITHM_VERSION,
            params=params.to_dict(),
            sample_rate=rate,
            input_metadata=signal.metadata,
            notes=tuple(notes),
        )
    }

    # Enveloppe : calculée pour un signal brut/rectifié ; le signal lui-même sinon.
    if signal.data_type == EMG_ENVELOPE:
        env = x
    else:
        env = envelope(x, rate, params.envelope_method, params.envelope_window_s)
        intermediates["emg_envelope"] = _with_type(signal, env, EMG_ENVELOPE)

    if params.mvc_value is not None:
        # Cohérence : l'activation est évaluée sur l'enveloppe normalisée en %MVC.
        env = env * (100.0 / params.mvc_value)

    if params.activation_enabled:
        times = signal.time_axis()
        activation: dict[str, Any] = {}
        for channel in range(signal.n_channels):
            label = _channel_label(signal, channel)
            activation[label] = detect_activation(
                env[channel],
                times,
                baseline_s=params.activation_baseline_s,
                k_sigma=params.activation_k_sigma,
                min_duration_s=params.activation_min_duration_s,
            )
        results["emg_activation"] = FeatureResult(
            name="emg_activation",
            values=activation,
            algorithm_version=ALGORITHM_VERSION,
            params=params.to_dict(),
            sample_rate=rate,
            input_metadata=signal.metadata,
            notes=("seuil de baseline : le début du signal est supposé au repos",),
        )

    return results, intermediates


def _with_type(signal: Signal, samples: np.ndarray, data_type: str) -> Signal:
    """Signal dérivé (même métadonnées, nouveaux échantillons et type)."""
    return Signal(
        samples=samples,
        sample_rate=signal.sample_rate,
        data_type=data_type,
        units=signal.units,
        calibration=signal.calibration,
        channel_ids=signal.channel_ids,
        timestamps=signal.timestamps,
    )


def _channel_label(signal: Signal, channel: int) -> str:
    if signal.channel_ids is not None:
        return signal.channel_ids[channel]
    return f"channel_{channel}"
