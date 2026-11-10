"""Contrat de la couche plateforme : TOUT ce qui dépend de l'OS vit ici (ou dans un adaptateur).

Règle du module (AGENTS.md) : pas de ``fcntl``, ``os.getuid``, chemins en dur
(`/Users`, `~/Library`, ``AppData``) en dehors de ``platform/`` et des adaptateurs.
Un test garde-fou le vérifie (P01).
"""

from __future__ import annotations

from enum import StrEnum
from typing import Protocol, runtime_checkable


class BluetoothStatus(StrEnum):
    """État du Bluetooth local vu par le module."""

    AVAILABLE = "available"  # allumé et utilisable
    UNAVAILABLE = "unavailable"  # éteint ou absent
    UNKNOWN = "unknown"  # non déterminé (ou stub non implémenté)


@runtime_checkable
class PlatformServices(Protocol):
    """Services OS utilisés par le daemon.

    Toutes les méthodes sont synchrones et non bloquantes : si elles sont appelées
    depuis la boucle asyncio, passer par un exécuteur (``run_in_executor``).
    """

    def prevent_sleep(self) -> None:
        """Empêche la mise en veille pendant une séance."""
        ...

    def allow_sleep(self) -> None:
        """Réautorise la mise en veille (inverse de :meth:`prevent_sleep`)."""
        ...

    def open_url(self, url: str) -> None:
        """Ouvre une URL dans le navigateur par défaut."""
        ...

    def notify(self, title: str, body: str) -> None:
        """Affiche une notification système."""
        ...

    def autostart_enable(self) -> None:
        """Active le démarrage automatique au boot (P14)."""
        ...

    def autostart_disable(self) -> None:
        """Désactive le démarrage automatique (P14)."""
        ...

    def autostart_is_enabled(self) -> bool:
        """Indique si le démarrage automatique est actif."""
        ...

    def bluetooth_status(self) -> BluetoothStatus:
        """État du Bluetooth local (P10)."""
        ...
