"""Types partagés de l'authentification (P06)."""

from __future__ import annotations

from dataclasses import dataclass


@dataclass(frozen=True, slots=True)
class TokenPair:
    """Paire de jetons du backend.

    Le refresh est un secret : il est rotatif (à chaque renouvellement,
    l'ancien est blacklisté côté serveur) et ne doit jamais apparaître dans
    les logs.
    """

    access: str
    refresh: str
