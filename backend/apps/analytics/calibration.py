"""Calibrations MVC / baseline repos (feature 09 — revue de roadmap).

À la fin d'une séance ``session_type = calibration``, chaque canal EMG porte
une ``setups.Calibration`` :

- **MVC** : valeur MAXIMALE du RMS glissant (fenêtre configurable via le
  paramètre de run ``mvc_window_s``, défaut 500 ms) ;
- **baseline repos** : niveau MOYEN du signal au repos (moyenne du RMS
  glissant sur la capture).

Porte de qualité : un canal SATURÉ (≥ 5 % d'échantillons hors pleine échelle
ADC ±32768, même seuil d'erreur que le rapport de qualité du moteur) ou un
effort TROP FAIBLE (pic < 3 × repos) → :class:`CalibrationServiceError` → le
run est marqué ``failed`` avec un message explicite et AUCUNE calibration n'est
créée.

Module pur (NumPy) — la persistance (remplacement de l'ancienne calibration
par ``valid_until``, création des lignes) est dans ``apps.analytics.services``.
"""

from __future__ import annotations

from dataclasses import dataclass

import numpy as np

#: Fenêtre RMS glissante par défaut pour les calibrations (s).
DEFAULT_MVC_WINDOW_S = 0.5

#: Seuil d'effort minimal : pic du RMS glissant ≥ facteur × repos, sinon la
#: contraction est jugée trop faible pour une MVC exploitable.
_MVC_MIN_PEAK_OVER_REST = 3.0

#: Fraction d'échantillons saturés à partir de laquelle le canal est rejeté
#: (même seuil « error » que ``engine.quality._check_saturation``).
_SATURATION_ERROR_FRACTION = 0.05

#: Pleine échelle ADC attendue sur les signaux EMG bruts (unités ``raw``).
EMG_SATURATION_RANGE: tuple[float, float] = (-32768.0, 32768.0)


class CalibrationServiceError(Exception):
    """Calibration impossible (signal saturé, effort trop faible...)."""

    def __init__(self, message: str) -> None:
        super().__init__(message)
        self.message = message


def sliding_rms(x: np.ndarray, sample_rate: float, window_s: float) -> np.ndarray:
    """RMS glissant (fenêtre ``window_s`` secondes, pas 1 échantillon).

    NaN remplacés par 0 (un trou ne doit pas empoisonner la moyenne mobile).
    Retourne un tableau de longueur ``n - width + 1``.
    """
    x2 = np.square(np.nan_to_num(x, nan=0.0))
    width = max(2, int(round(window_s * sample_rate)))
    if width > x2.size:
        width = x2.size
    csum = np.cumsum(np.insert(x2, 0, 0.0))
    n_windows = x2.size - width + 1
    sums = csum[width : width + n_windows] - csum[:n_windows]
    return np.sqrt(sums / width)


@dataclass(frozen=True)
class ChannelCalibration:
    """Valeurs de calibration d'UN canal EMG (prête à persister)."""

    channel_number: int
    mvc_rms: float | None
    rest_rms: float
    saturated_fraction: float


def assess_channel(
    signal,
    channel_index: int,
    channel_number: int,
    *,
    window_s: float = DEFAULT_MVC_WINDOW_S,
) -> ChannelCalibration:
    """Calcule MVC (max RMS glissant), baseline repos et saturation d'un canal."""
    x = signal.samples[channel_index]
    rms = sliding_rms(x, signal.sample_rate, window_s)
    rest = float(np.nanmean(rms)) if rms.size else 0.0
    mvc = float(np.nanmax(rms)) if rms.size else 0.0
    low, high = EMG_SATURATION_RANGE
    finite = x[np.isfinite(x)]
    saturated_fraction = float(np.mean((finite <= low) | (finite >= high))) if finite.size else 0.0
    return ChannelCalibration(
        channel_number=channel_number,
        mvc_rms=mvc if mvc > 0 else None,
        rest_rms=rest,
        saturated_fraction=saturated_fraction,
    )


def check_mvc_quality(cal: ChannelCalibration) -> str | None:
    """Message d'erreur si le canal ne convient pas à une calibration MVC.

    Retourne ``None`` si le canal est exploitable.
    """
    if cal.saturated_fraction >= _SATURATION_ERROR_FRACTION:
        return (
            f"canal {cal.channel_number} : signal saturé "
            f"({cal.saturated_fraction:.1%} des échantillons hors pleine échelle) — "
            "calibration MVC impossible"
        )
    if cal.mvc_rms is None or cal.rest_rms <= 0:
        return (
            f"canal {cal.channel_number} : signal trop faible pour une calibration MVC "
            "(pas de contraction détectée)"
        )
    if cal.mvc_rms < _MVC_MIN_PEAK_OVER_REST * cal.rest_rms:
        return (
            f"canal {cal.channel_number} : effort trop faible pour une calibration MVC "
            f"(pic {cal.mvc_rms:.1f} < {_MVC_MIN_PEAK_OVER_REST:g} × repos {cal.rest_rms:.1f})"
        )
    return None


def check_rest_quality(cal: ChannelCalibration) -> str | None:
    """Message d'erreur si le canal ne convient pas à une baseline repos."""
    if cal.saturated_fraction >= _SATURATION_ERROR_FRACTION:
        return (
            f"canal {cal.channel_number} : signal saturé "
            f"({cal.saturated_fraction:.1%} des échantillons hors pleine échelle) — "
            "baseline repos impossible"
        )
    if cal.rest_rms <= 0:
        return f"canal {cal.channel_number} : signal nul — baseline repos impossible"
    return None
