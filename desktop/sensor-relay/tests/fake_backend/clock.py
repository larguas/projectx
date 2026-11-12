"""Horloge pilotable partagée entre le faux backend et les clients de test.

Permet d'avancer le temps simulé sans attendre réellement (expiration de code,
rotation de jetons…) : le ``FakeBackendState`` et la fonction ``sleep`` injectée
dans le flux partagent la même instance.
"""

from __future__ import annotations

import time


class FakeClock:
    """Horloge pilotable ; ``now()`` renvoie l'instant simulé courant."""

    def __init__(self, start: float | None = None) -> None:
        self._now = time.time() if start is None else start

    def now(self) -> float:
        return self._now

    def advance(self, seconds: float) -> None:
        """Avance l'horloge simulée de ``seconds`` (négatif autorisé)."""
        self._now += seconds
