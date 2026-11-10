"""Compteurs de séquence par flux d'acquisition.

Un **flux** est le triplet ``(session_id, device_id, data_type)`` : c'est la
clé du contrat backend (contrainte unique ``DataBlock``, détection des trous et
idempotence — ``PROTOCOL.md`` §2/§3). Pour un même flux, les numéros sont
**strictement croissants sans trou** ; des flux distincts sont indépendants.

Persistance : l'interface :class:`SequenceStore` est ici implémentée en mémoire
(P02) et sera remplacée par SQLite en P05 sans changer le compteur.

Reprise après redémarrage : un compteur construit sur un store existant relit
la dernière valeur du flux et reprend à ``dernière + 1`` — jamais de retour à
zéro, donc pas de numéro réémis. Le numéro est persisté **à la délivrance**
(réservation) ; comme un bloc n'est supprimé de l'outbox (P05) qu'après accusé,
aucun trou ne peut apparaître en fonctionnement normal.
"""

from __future__ import annotations

import threading
from abc import ABC, abstractmethod
from dataclasses import dataclass
from enum import Enum


def _normalize_data_type(data_type: str | Enum) -> str:
    """Clé du flux : la **valeur fil** de ``data_type``.

    Un ``DataType`` (Enum mixte ``str``) est normalisé sur sa valeur
    (``"emg_raw"``) — ``str(member)`` donnerait ``"DataType.EMG_RAW"`` et créerait
    un faux flux distinct du même bloc passé en simple string.
    """
    return str(data_type.value) if isinstance(data_type, Enum) else str(data_type)


@dataclass(frozen=True, order=True)
class StreamKey:
    """Identifie un flux : ``(session, device, data_type)``."""

    session_id: str
    device_id: str
    data_type: str


class SequenceStore(ABC):
    """Persistance des derniers numéros de séquence par flux.

    ``load`` retourne ``None`` si le flux est inconnu (première utilisation).
    Une implémentation doit être sûre pour un usage concurrent (P05 : SQLite).
    """

    @abstractmethod
    def load(self, key: StreamKey) -> int | None:
        """Dernier numéro délivré pour le flux, ou ``None`` s'il est neuf."""

    @abstractmethod
    def save(self, key: StreamKey, sequence_number: int) -> None:
        """Persiste un numéro délivré (dernier écrit gagne)."""


class InMemorySequenceStore(SequenceStore):
    """Store en mémoire (P02) — remplacé par SQLite en P05.

    Usage mono-process ; le verrou rend les opérations atomiques si un thread
    partage le store (le compteur :class:`SequenceCounter` est déjà sérialisé).
    """

    def __init__(self) -> None:
        self._last: dict[StreamKey, int] = {}
        self._lock = threading.Lock()

    def load(self, key: StreamKey) -> int | None:
        with self._lock:
            return self._last.get(key)

    def save(self, key: StreamKey, sequence_number: int) -> None:
        with self._lock:
            self._last[key] = sequence_number


class SequenceCounter:
    """Délivre des numéros de séquence strictement croissants par flux.

    Reprise : au premier usage d'un flux, le compteur relit le store et commence
    à ``load(key) + 1`` (ou à ``0`` pour un flux neuf). Chaque numéro délivré est
    immédiatement persisté, donc un redémarrage (nouveau compteur sur le même
    store) ne réémet jamais un numéro déjà délivré.

    Thread-safe : une seule opération critique par appel, sans I/O bloquante —
    utilisable tel quel depuis la boucle asyncio tant que le store est en mémoire.
    """

    def __init__(self, store: SequenceStore) -> None:
        self._store = store
        self._lock = threading.Lock()
        self._next: dict[StreamKey, int] = {}

    def next(self, session_id: str, device_id: str, data_type: str | Enum) -> int:
        """Prochain numéro du flux (délivré **et** persisté).

        :param data_type: valeur de ``data_type`` du bloc (``DataType`` ou str).
        """
        key = StreamKey(
            session_id=session_id, device_id=device_id, data_type=_normalize_data_type(data_type)
        )
        with self._lock:
            if key not in self._next:
                last = self._store.load(key)
                self._next[key] = 0 if last is None else last + 1
            value = self._next[key]
            self._store.save(key, value)
            self._next[key] = value + 1
            return value
