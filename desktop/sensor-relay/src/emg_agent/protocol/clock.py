"""Horloge d'acquisition : timestamps cohérents, sans dérive cumulée.

Principe (règle AGENTS.md : « les timestamps d'acquisition viennent du compteur
d'échantillons / de l'horloge monotone ») :

- au début du flux, un **point d'ancrage** fixe un instant UTC et son équivalent
  sur l'horloge monotone (``time.monotonic()``) ;
- le timestamp de l'échantillon ``i`` est calculé **arithmétiquement** depuis
  l'ancre : ``ancre + i / sample_rate`` (+ gaps déclarés). Pas d'accumulation
  d'intervalles échantillon par échantillon : aucune dérive cumulée, même sur
  des millions d'échantillons ;
- après une coupure, :meth:`AcquisitionClock.reanchor` déplace **explicitement**
  le point d'ancrage effectif du gap — jamais de « rattrapage » implicite.

L'ancre n'est lue qu'une fois : la ligne temporelle d'acquisition est insensible
aux sauts d'horloge système (NTP) pendant la séance ; c'est le comportement
attendu pour des timestamps d'acquisition reconstitués côté client.
"""

from __future__ import annotations

import time
from datetime import UTC, datetime, timedelta


class AcquisitionClock:
    """Horloge d'acquisition ancrée sur l'horloge monotone au début du flux.

    :param sample_rate: fréquence nominale en Hz (doit être > 0).
    """

    def __init__(self, sample_rate: float) -> None:
        if sample_rate <= 0:
            raise ValueError(f"sample_rate doit être > 0 (obtenu : {sample_rate})")
        self._rate = float(sample_rate)
        self._anchor_utc = datetime.now(UTC)  # ancre UTC…
        self._anchor_mono = time.monotonic()  # … lue sur l'horloge monotone
        self._gaps_total = 0.0  # somme des gaps déclarés par reanchor()
        self._last_index = -1  # dernier index demandé (pour la dérive)

    @property
    def sample_rate(self) -> float:
        """Fréquence nominale en Hz."""
        return self._rate

    @property
    def anchor(self) -> datetime:
        """Point d'ancrage initial (instant UTC du début du flux)."""
        return self._anchor_utc

    @property
    def effective_anchor(self) -> datetime:
        """Ancre effective après les gaps déclarés (``ancre + Σ gaps``)."""
        return self._anchor_utc + timedelta(seconds=self._gaps_total)

    def timestamp_for_sample(self, index: int) -> datetime:
        """Timestamp UTC de l'échantillon ``index`` du flux.

        Calcul arithmétique depuis l'ancre (une seule division) : la précision ne
        dégrade pas avec le nombre d'échantillons. Les gaps déclarés par
        :meth:`reanchor` sont ajoutés à tous les timestamps suivants.
        """
        if index < 0:
            raise ValueError(f"index d'échantillon négatif : {index}")
        self._last_index = max(self._last_index, index)
        return self._anchor_utc + timedelta(seconds=index / self._rate + self._gaps_total)

    def elapsed_seconds(self, mono_now: float | None = None) -> float:
        """Temps écoulé depuis l'ancre (horloge monotone), gaps déclarés inclus.

        Sert à calculer les ``offset_ms`` des marqueurs de façon cohérente avec
        les timestamps des blocs (doc P08).
        """
        now = time.monotonic() if mono_now is None else mono_now
        return max(0.0, now - self._anchor_mono) + self._gaps_total

    def reanchor(self, gap_seconds: float) -> None:
        """Déclare une coupure de ``gap_seconds`` secondes : nouveau point d'ancrage.

        L'ancre effective avance du gap ; les timestamps déjà émis ne sont pas
        modifiés (blocs immuables), seuls les suivants sont décalés. Le gap est
        mesuré par le collecteur (ex. durée de la coupure BLE) sur l'horloge
        monotone, puis déclaré ici — jamais d'estimation implicite.
        """
        if gap_seconds < 0:
            raise ValueError(f"gap_seconds doit être >= 0 (obtenu : {gap_seconds})")
        self._gaps_total += float(gap_seconds)

    def drift_seconds(self) -> float:
        """Dérive du modèle d'horloge par rapport au temps réel écoulé.

        Écart, en secondes, entre l'instant modèle du **prochain** échantillon
        (dernier index émis + 1, gaps inclus) et le temps monotone réellement
        écoulé depuis l'ancre. Positif : le modèle avance sur le temps réel
        (capteur plus rapide que son taux nominal). Calculée depuis l'ancre,
        jamais incrémentale → aucune accumulation d'erreur. ``0.0`` si aucun
        échantillon n'a encore été demandé.
        """
        if self._last_index < 0:
            return 0.0
        model_elapsed = (self._last_index + 1) / self._rate + self._gaps_total
        real_elapsed = time.monotonic() - self._anchor_mono
        return model_elapsed - real_elapsed
