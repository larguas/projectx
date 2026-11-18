"""Fenêtrage temporel : découpe un signal en fenêtres (durée + recouvrement).

Les résultats des features par fenêtre sont alignés sur le temps via les champs
``t_start``/``t_end`` de chaque :class:`Window` (déduits des horodatages du signal
s'ils existent, sinon de l'index / ``sample_rate``).
"""

from __future__ import annotations

from dataclasses import dataclass

import numpy as np

from .types import SignalError


@dataclass(frozen=True)
class Window:
    """Fenêtre d'échantillons : ``[start_idx, end_idx)`` + temps (s) associés."""

    start_idx: int
    end_idx: int  # exclusif
    t_start: float
    t_end: float

    @property
    def n_samples(self) -> int:
        return self.end_idx - self.start_idx

    @property
    def duration_s(self) -> float:
        return self.t_end - self.t_start


def compute_windows(
    n_samples: int,
    sample_rate: float,
    duration_s: float,
    overlap_ratio: float = 0.5,
    include_partial_tail: bool = True,
    timestamps: np.ndarray | None = None,
) -> list[Window]:
    """Découpe ``n_samples`` échantillons en fenêtres glissantes.

    - pas d'avance = ``durée × (1 - overlap_ratio)`` (arrondi, ≥ 1 échantillon) ;
    - seules les fenêtres complètes sont produites, sauf fenêtre partielle finale :
      si le reste du signal couvre au moins 50 % d'une fenêtre et
      ``include_partial_tail`` est vrai, une dernière fenêtre partielle est ajoutée
      (pour ne pas tronquer la fin du signal, utile à la détection d'activation) ;
    - liste vide si le signal est trop court pour une fenêtre complète.
    """
    if duration_s <= 0:
        raise SignalError(f"duration_s doit être > 0, reçu {duration_s!r}")
    if not (0.0 <= overlap_ratio < 1.0):
        raise SignalError(f"overlap_ratio doit être dans [0, 1), reçu {overlap_ratio!r}")

    n_window = int(round(duration_s * sample_rate))
    if n_window < 1:
        raise SignalError(
            f"durée de fenêtre ({duration_s} s) inférieure à un échantillon "
            f"à {sample_rate} Hz ; augmentez window_duration_s ou la fréquence"
        )
    step = max(1, int(round(n_window * (1.0 - overlap_ratio))))

    times = timestamps if timestamps is not None else np.arange(n_samples) / sample_rate

    windows: list[Window] = []
    start = 0
    while start + n_window <= n_samples:
        windows.append(
            Window(start, start + n_window, float(times[start]), float(times[start + n_window - 1]))
        )
        start += step

    if include_partial_tail and windows:
        last_end = windows[-1].end_idx
        remainder = n_samples - last_end
        # Reste non nul, < une fenêtre complète (sinon il aurait été produit),
        # et couvrant au moins la moitié d'une fenêtre.
        if 0 < remainder < n_window and remainder * 2 >= n_window:
            windows.append(
                Window(last_end, n_samples, float(times[last_end]), float(times[n_samples - 1]))
            )

    return windows
