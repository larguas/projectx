"""Prétraitement EMG : filtres zéro-phase, rectification, enveloppe, RMS.

Toutes les fonctions opèrent sur des matrices ``(n_channels, n_samples)`` et
appliquent le traitement le long de l'axe temps (axe 1). Les filtres sont
zéro-phase (``sosfiltfilt``/``filtfilt``) : aucun décalage temporel n'est introduit.

Erreur explicite si une borne de fréquence viole la limite de Nyquist du signal —
c'est le rôle de cette couche de refuser un filtrage non physique plutôt que de
laisser SciPy produire des résultats trompeurs.
"""

from __future__ import annotations

import numpy as np
from scipy import ndimage, signal

from .types import SignalError


def bandpass_filter(
    x: np.ndarray,
    sample_rate: float,
    low_hz: float,
    high_hz: float,
    order: int = 4,
) -> np.ndarray:
    """Passe-bande Butterworth zéro-phase (``sosfiltfilt``).

    Lève :class:`SignalError` si ``0 < low < high`` n'est pas vérifié ou si la borne
    haute atteint/dépasse la fréquence de Nyquist (``sample_rate / 2``).
    """
    _validate_band(sample_rate, low_hz, high_hz)
    sos = signal.butter(order, [low_hz, high_hz], btype="bandpass", fs=sample_rate, output="sos")
    return _filtfilt_sos(sos, x, "passe-bande")


def notch_filter(
    x: np.ndarray, sample_rate: float, freq_hz: float = 50.0, q: float = 30.0
) -> np.ndarray:
    """Notch (rejet de fréquence unique, ex. hum 50/60 Hz), zéro-phase."""
    if not (np.isfinite(freq_hz) and freq_hz > 0):
        raise SignalError(f"notch_freq_hz doit être > 0, reçu {freq_hz!r}")
    nyquist = sample_rate / 2.0
    if freq_hz >= nyquist:
        raise SignalError(
            f"fréquence de notch {freq_hz} Hz ≥ Nyquist ({nyquist:g} Hz à fs={sample_rate:g} Hz) : "
            "impossible de la rejeter sans aliasing, baissez notch_freq_hz ou augmentez la fréquence"
        )
    b, a = signal.iirnotch(freq_hz, q, fs=sample_rate)
    try:
        return signal.filtfilt(b, a, x, axis=1)
    except ValueError as exc:
        raise SignalError(f"notch : signal trop court pour un filtrage zéro-phase ({exc})") from exc


def rectify(x: np.ndarray) -> np.ndarray:
    """Rectification (valeur absolue)."""
    return np.abs(x)


def envelope(
    x: np.ndarray, sample_rate: float, method: str = "rms", window_s: float = 0.1
) -> np.ndarray:
    """Enveloppe d'amplitude du signal.

    - ``"rms"`` : fenêtre RMS glissante de largeur ``window_s`` (moyenne uniforme de
      ``x²`` puis racine carrée, bordures en réflexion) ;
    - ``"lowpass"`` : passe-bas Butterworth d'ordre 4 zéro-phase, coupure
      ``1 / window_s`` Hz.
    """
    if method == "rms":
        n_window = max(1, int(round(sample_rate * window_s)))
        # Moyenne uniforme le long de l'axe temps uniquement (size par axe).
        mean_square = ndimage.uniform_filter(np.square(x), size=(1, n_window))
        return np.sqrt(mean_square)
    if method == "lowpass":
        cutoff_hz = 1.0 / window_s
        nyquist = sample_rate / 2.0
        if cutoff_hz >= nyquist:
            raise SignalError(
                f"enveloppe 'lowpass' : coupure {cutoff_hz:g} Hz ≥ Nyquist "
                f"({nyquist:g} Hz à fs={sample_rate:g} Hz) ; augmentez envelope_window_s"
            )
        sos = signal.butter(4, cutoff_hz, btype="lowpass", fs=sample_rate, output="sos")
        return _filtfilt_sos(sos, x, "enveloppe passe-bas")
    raise SignalError(f"méthode d'enveloppe inconnue : {method!r} (attendu 'rms' ou 'lowpass')")


def rms(x: np.ndarray) -> np.ndarray:
    """RMS global par canal : ``sqrt(mean(x²))`` sur tout le signal."""
    return np.sqrt(np.mean(np.square(x), axis=1))


def _validate_band(sample_rate: float, low_hz: float, high_hz: float) -> None:
    if not (low_hz > 0 and high_hz > low_hz):
        raise SignalError(
            f"passe-bande invalide : attendu 0 < low < high, reçu {low_hz}…{high_hz} Hz"
        )
    nyquist = sample_rate / 2.0
    if high_hz >= nyquist:
        raise SignalError(
            f"borne haute du passe-bande ({high_hz:g} Hz) ≥ Nyquist ({nyquist:g} Hz à "
            f"fs={sample_rate:g} Hz) : fréquence d'échantillonnage trop basse pour cette "
            "bande — baissez bandpass_high_hz ou augmentez la fréquence d'échantillonnage"
        )


def _filtfilt_sos(sos: np.ndarray, x: np.ndarray, label: str) -> np.ndarray:
    try:
        return signal.sosfiltfilt(sos, x, axis=1)
    except ValueError as exc:
        raise SignalError(
            f"{label} : signal trop court pour un filtrage zéro-phase "
            f"({x.shape[1]} échantillons) — allongez le signal ou réduisez l'ordre du filtre"
        ) from exc
