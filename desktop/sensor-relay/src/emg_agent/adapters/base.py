from __future__ import annotations

import abc
from collections.abc import AsyncIterator

from emg_agent.adapters.types import AdapterEvent, SampleFrame, SensorDescriptor, SensorInfo


class AdapterError(Exception):
    """Erreur typée levée par un adaptateur capteur."""


class AdapterDisconnected(AdapterError):
    """Le capteur est déconnecté pendant le flux."""


class AdapterNotFound(AdapterError):
    """Le capteur demandé est introuvable."""


class AdapterConnectionError(AdapterError):
    """La connexion au capteur a échoué."""


class SensorAdapter(abc.ABC):
    """Contrat unique que tout capteur respecte (asyncio)."""

    name: str

    @abc.abstractmethod
    async def discover(self) -> list[SensorDescriptor]:
        """Détecte les capteurs disponibles."""

    @abc.abstractmethod
    async def connect(self, descriptor: SensorDescriptor) -> SensorInfo:
        """Établit la connexion et retourne les informations du capteur."""

    @abc.abstractmethod
    async def disconnect(self) -> None:
        """Ferme la connexion proprement."""

    @abc.abstractmethod
    def info(self) -> SensorInfo | None:
        """Informations du capteur connecté, ou None."""

    @abc.abstractmethod
    def stream(self) -> AsyncIterator[SampleFrame]:
        """Flux de trames ; se termine proprement à la déconnexion.

        Aucune exception non typée ne doit s'échapper : lever ``AdapterError``
        ou une sous-classe (ex. ``AdapterDisconnected``).
        """

    @abc.abstractmethod
    def events(self) -> AsyncIterator[AdapterEvent]:
        """Flux d'événements de l'adaptateur (connecté, déconnecté, erreur…)."""
