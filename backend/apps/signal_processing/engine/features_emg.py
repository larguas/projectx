"""Features EMG par fenêtre + détection d'activation.

Les features temporelles (RMS, MAV, iEMG, Peak, ZC, WL) sont calculées sur le
signal tel qu'il arrive à cette couche (brut filtré, rectifié ou enveloppe — c'est
le pipeline qui décide). Les features spectrales (Mean/Median Frequency via Welch)
n'ont de sens que sur un signal non rectifié : le pipeline les remplace par NaN
pour les autres types, avec une note explicite.

iEMG = intégrale de la valeur absolue sur la fenêtre : ``mean(|x|) × Δt`` (unités
du signal · s), ce qui la distingue de MAV (moyenne de |x|).
"""

from __future__ import annotations

import numpy as np
from scipy import signal

from .types import SignalError
from .windows import Window

#: Longueur minimale d'une fenêtre pour que les features spectrales aient un sens.
MIN_SPECTRAL_SAMPLES = 32

#: Toutes les features par fenêtre, dans l'ordre de sortie.
FEATURE_NAMES: tuple[str, ...] = (
    "rms",
    "mav",
    "iemg",
    "peak",
    "mean_freq",
    "median_freq",
    "zero_crossing_rate",
    "waveform_length",
)

#: Features d'amplitude — seules elles sont normalisables en %MVC.
AMPLITUDE_FEATURES: frozenset[str] = frozenset({"rms", "mav", "iemg", "peak"})


def compute_windowed_features(
    x: np.ndarray,
    sample_rate: float,
    windows: list[Window],
    *,
    allowed: frozenset[str] = frozenset(FEATURE_NAMES),
    mvc_value: float | None = None,
) -> tuple[dict[str, np.ndarray], list[str]]:
    """Calcule les features EMG par canal et par fenêtre.

    Retourne ``(features, notes)`` : ``features`` mappe chaque nom de feature à un
    ndarray ``(n_channels, n_windows)`` ; les features non autorisées (inadaptées au
    type de signal) sont remplies de NaN et une note explicative est ajoutée. Si
    ``mvc_value`` est fournie, les features d'amplitude sont rapportées en %MVC.
    """
    unknown = set(allowed) - set(FEATURE_NAMES)
    if unknown:
        raise SignalError(f"features inconnues : {sorted(unknown)}")
    n_channels = x.shape[0]
    n_windows = len(windows)

    features: dict[str, np.ndarray] = {}
    for name in FEATURE_NAMES:
        # Schéma fixe : toutes les features sont présentes (NaN si non autorisées).
        values = np.full((n_channels, n_windows), np.nan, dtype=np.float64)
        if name in allowed:
            for channel in range(n_channels):
                for i, window in enumerate(windows):
                    segment = x[channel, window.start_idx : window.end_idx]
                    values[channel, i] = _feature_value(
                        name, segment, window.duration_s, sample_rate
                    )
            if mvc_value is not None and name in AMPLITUDE_FEATURES:
                values *= 100.0 / mvc_value
        features[name] = values

    notes: list[str] = []
    skipped = [name for name in FEATURE_NAMES if name not in allowed]
    if skipped:
        notes.append(
            "features indisponibles pour ce type de signal (remplies de NaN) : "
            + ", ".join(skipped)
        )
    return features, notes


def detect_activation(
    envelope_1d: np.ndarray,
    times: np.ndarray,
    *,
    baseline_s: float,
    k_sigma: float,
    min_duration_s: float = 0.0,
) -> dict:
    """Détecte les phases actives sur une enveloppe (1 canal).

    Seuil = ``moyenne(baseline) + k × écart-type(baseline)``, la baseline étant le
    premier ``baseline_s`` secondes de signal (repos supposé au début — limitation
    documentée si le signal commence en activité). Les échantillons ≥ seuil sont
    fusionnés en phases contiguës ; les phases plus courtes que ``min_duration_s``
    sont écartées. Retourne un dict JSON-sérialisable :
    ``threshold``, ``phases`` (paires ``[t_start, t_end]``), ``activation_ratio``,
    ``n_phases``.
    """
    if envelope_1d.shape != times.shape:
        raise SignalError(
            f"envelope/times de longueurs différentes ({envelope_1d.shape[0]} vs {times.shape[0]})"
        )
    n = len(envelope_1d)
    total_duration = float(times[-1] - times[0]) if n > 1 else 0.0

    baseline_end = times[0] + baseline_s
    n_baseline = max(1, int(np.searchsorted(times, baseline_end)))
    baseline = envelope_1d[:n_baseline]
    threshold = float(np.mean(baseline) + k_sigma * np.std(baseline))

    active = envelope_1d >= threshold
    phases: list[list[float]] = []
    start: int | None = None
    for i in range(n):
        if active[i] and start is None:
            start = i
        elif not active[i] and start is not None:
            _append_phase(phases, times[start:i], min_duration_s)
            start = None
    if start is not None:
        _append_phase(phases, times[start:n], min_duration_s)

    active_time = sum(t1 - t0 for t0, t1 in phases)
    ratio = active_time / total_duration if total_duration > 0 else 0.0
    return {
        "threshold": threshold,
        "phases": phases,
        "activation_ratio": float(ratio),
        "n_phases": len(phases),
    }


def _append_phase(
    phases: list[list[float]], segment_times: np.ndarray, min_duration_s: float
) -> None:
    if segment_times.size < 2:
        return
    t0, t1 = float(segment_times[0]), float(segment_times[-1])
    if t1 - t0 >= min_duration_s:
        phases.append([t0, t1])


# --- Features élémentaires (sur un segment 1D) ---------------------------------


def _feature_value(name: str, segment: np.ndarray, duration_s: float, sample_rate: float) -> float:
    if name == "rms":
        return float(np.sqrt(np.mean(np.square(segment))))
    if name == "mav":
        return float(np.mean(np.abs(segment)))
    if name == "iemg":
        return float(np.mean(np.abs(segment)) * duration_s)
    if name == "peak":
        return float(np.max(np.abs(segment)))
    if name in ("mean_freq", "median_freq"):
        mean_f, median_f = _spectral_frequencies(segment, sample_rate)
        return mean_f if name == "mean_freq" else median_f
    if name == "zero_crossing_rate":
        crossings = _zero_crossings(segment)
        return float(crossings / duration_s) if duration_s > 0 else 0.0
    if name == "waveform_length":
        return float(np.sum(np.abs(np.diff(segment))))
    raise SignalError(f"feature inconnue : {name!r}")


def _spectral_frequencies(segment: np.ndarray, sample_rate: float) -> tuple[float, float]:
    """Mean/Median Frequency via PSD de Welch (pondération par la puissance)."""
    if segment.size < MIN_SPECTRAL_SAMPLES:
        return float("nan"), float("nan")
    # nperseg explicite : évite l'avertissement de Welch sur les fenêtres courtes.
    freqs, psd = signal.welch(segment, fs=sample_rate, nperseg=min(256, segment.size))
    total_power = float(np.sum(psd))
    if not np.isfinite(total_power) or total_power <= 0:
        return float("nan"), float("nan")
    mean_f = float(np.sum(freqs * psd) / total_power)
    median_f = float(np.interp(0.5 * total_power, np.cumsum(psd), freqs))
    return mean_f, median_f


def _zero_crossings(segment: np.ndarray) -> int:
    """Nombre de changements de signe (les zéros exacts ne comptent qu'une fois)."""
    signs = np.sign(segment)
    nonzero = signs[signs != 0]
    if nonzero.size < 2:
        return 0
    return int(np.count_nonzero(nonzero[1:] != nonzero[:-1]))
