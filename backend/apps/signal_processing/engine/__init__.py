"""Moteur de traitement du signal EMG/IMU (feature 08).

Bibliothèque Python pure (NumPy/SciPy), **sans dépendance à Django** — l'adaptateur
Django arrive en feature 09. API publique :

- :class:`Signal`, :class:`ProcessingParams`, :class:`FeatureResult` (types) ;
- :func:`run` — pipeline complet adapté au ``data_type`` du signal ;
- :func:`assess_quality`, filtres (:func:`bandpass_filter`, :func:`notch_filter`,
  :func:`envelope`), features EMG, analyse IMU, fenêtrage ;
- :func:`load_csv` / :func:`load_npz` — lecture de signaux.

``ALGORITHM_VERSION`` (semver) identifie l'état des algorithmes : incrémentée à
chaque changement d'algorithme pour garantir la traçabilité des résultats.
"""

from .features_emg import (
    AMPLITUDE_FEATURES,
    FEATURE_NAMES,
    MIN_SPECTRAL_SAMPLES,
    compute_windowed_features,
    detect_activation,
)
from .imu import acceleration_norm, analyze_imu, angular_speed, detect_repetitions, segment_phases
from .io import load_csv, load_npz, write_csv
from .pipeline import PipelineResult, run
from .preprocessing import bandpass_filter, envelope, notch_filter, rectify, rms
from .quality import ALERT_WEIGHTS, QualityAlert, QualityReport, assess_quality
from .types import (
    ALGORITHM_VERSION,
    EMG_ENVELOPE,
    EMG_RAW,
    EMG_RECTIFIED,
    IMU_ACCEL,
    IMU_GYRO,
    IMU_ORIENTATION,
    KNOWN_DATA_TYPES,
    FeatureResult,
    ProcessingParams,
    Signal,
    SignalError,
)
from .windows import Window, compute_windows

__all__ = [
    "ALERT_WEIGHTS",
    "AMPLITUDE_FEATURES",
    "ALGORITHM_VERSION",
    "EMG_ENVELOPE",
    "EMG_RAW",
    "EMG_RECTIFIED",
    "FEATURE_NAMES",
    "IMU_ACCEL",
    "IMU_GYRO",
    "IMU_ORIENTATION",
    "KNOWN_DATA_TYPES",
    "MIN_SPECTRAL_SAMPLES",
    "FeatureResult",
    "PipelineResult",
    "ProcessingParams",
    "QualityAlert",
    "QualityReport",
    "Signal",
    "SignalError",
    "Window",
    "acceleration_norm",
    "angular_speed",
    "analyze_imu",
    "assess_quality",
    "bandpass_filter",
    "compute_windowed_features",
    "compute_windows",
    "detect_activation",
    "detect_repetitions",
    "envelope",
    "load_csv",
    "load_npz",
    "notch_filter",
    "rectify",
    "rms",
    "run",
    "segment_phases",
    "write_csv",
]
