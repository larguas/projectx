"""Abstraction de stockage des signaux bruts (décisions d'architecture n°3 et 5).

Les signaux bruts ne sont JAMAIS stockés en lignes PostgreSQL ni un fichier
par bloc : ils passent par ``RawStore`` en SEGMENTS. Un segment regroupe les
blocs d'un même flux ``(session, device, data_type)`` ; la base garde l'offset
et la longueur de chaque bloc (``DataBlock.offset`` / ``length``). Les autres
fichiers (photos, rapports) passent par le stockage Django classique
(``default_storage``) — les signaux bruts sont l'exception documentée.

Interface (feature 07) :

- ``append(path, payload)`` : ajoute un bloc au segment ``path`` (créé si
  absent). L'append est ATOMIQUE et sûr sous concurrence (écriture unique en
  mode ``O_APPEND`` + verrou de fichier) ; le ``fsync`` est CONFIGURABLE
  (durabilité vs débit — réglage ``RAW_STORE_FSYNC``).
- ``seal(path)`` : scelle le segment (plus d'append possible). C'est le point
  d'upload pour l'implémentation S3/MinIO : UN OBJET par segment scellé.
- ``open(path)`` : ouvre un segment en lecture seule (relecture des blocs via
  leurs offsets, consolidation de fin de séance).
- ``delete(session_id)`` : supprime TOUTES les données brutes d'une séance.

``segment_path`` est CONCRET dans la base : le même agencement de clés vaut
pour le stockage local et S3 (les chemins en base restent des clés relatives,
portables entre implémentations).
"""

from __future__ import annotations

import fcntl
import os
import shutil
from abc import ABC, abstractmethod
from dataclasses import dataclass
from pathlib import Path
from typing import BinaryIO


@dataclass(frozen=True)
class BlockPlacement:
    """Position d'un bloc DANS son segment, à persister sur ``DataBlock``."""

    offset: int
    length: int


class RawStore(ABC):
    """Stockage des signaux bruts par segments.

    Identité d'un bloc (idempotence) : ``(session, device, data_type,
    sequence_number)`` — réécrire un bloc déjà reçu doit être sans effet
    (contrôlé en service via la contrainte unique de ``DataBlock`` ; le store
    lui-même ne fait jamais de double append d'un même bloc).
    """

    @property
    def root(self) -> Path:
        """Racine de l'implémentation (répertoire local ; équivalent S3 à venir).

        Les fichiers CONSOLIDÉS de finalisation (``RawFile``) y sont écrits avec
        le même agencement par séance : ``{session}/{device}__{data_type}.npz``.
        """
        raise NotImplementedError

    def segment_path(self, session_id: str, device_id: str, data_type: str, index: int) -> str:
        """Clé RELATIVE du segment (identique local et S3/MinIO).

        Agencement : ``{session}/{device}__{data_type}__{index:05d}.seg`` —
        un sous-répertoire par séance (la suppression d'une séance est une
        arborescence entière), un fichier par segment du flux.
        """
        return f"{session_id}/{device_id}__{data_type}__{index:05d}.seg"

    @abstractmethod
    def append(self, path: str, payload: bytes) -> BlockPlacement:
        """Ajoute ``payload`` à la fin du segment ``path`` (créé si absent).

        Retourne le placement ``(offset, length)`` du bloc dans le segment.
        Sûr sous concurrence : deux appends simultanés sur le même segment ne
        s'écrasent jamais (append atomique + verrou de fichier).
        """

    @abstractmethod
    def seal(self, path: str) -> int:
        """Scelle le segment ``path`` : plus d'append possible.

        Retourne la taille finale en octets. Implémentation S3 : c'est ici que
        l'objet est uploadé (un objet par segment scellé).
        """

    @abstractmethod
    def open(self, path: str) -> BinaryIO:
        """Ouvre le segment ``path`` en lecture seule."""

    @abstractmethod
    def delete(self, session_id: str) -> int:
        """Supprime tous les segments de la séance. Retourne le nombre de fichiers supprimés."""


class LocalRawStore(RawStore):
    """Implémentation locale sur disque (fichiers sous ``root``).

    - append : ouverture en ``O_WRONLY | O_CREAT | O_APPEND``, écriture du bloc
      en UNE seule passe, ``fsync`` si configuré ; un verrou exclusif
      (``fcntl.flock``) sur un fichier compagnon ``*.lock`` sérialise les
      appends CONCURRENTS du même segment (multi-process compris — le verrou
      de base de données par séance est une première barrière, celle-ci est la
      seconde) ;
    - scellage : marqueur ``*.sealed`` + ``fsync`` du répertoire (le nom du
      fichier survit à un crash) ;
    - aucune gestion d'état en mémoire : tout est re-découvrable depuis le
      disque (les métadonnées de segment vivent en base).
    """

    def __init__(self, root: str | Path, *, fsync: bool = True) -> None:
        self._root = Path(root)
        self._fsync = fsync

    @property
    def root(self) -> Path:
        return self._root

    def _full_path(self, path: str) -> Path:
        return self._root / path

    def append(self, path: str, payload: bytes) -> BlockPlacement:
        full = self._full_path(path)
        full.parent.mkdir(parents=True, exist_ok=True)
        lock_file = open(str(full) + ".lock", "a+b")
        try:
            fcntl.flock(lock_file.fileno(), fcntl.LOCK_EX)
            fd = os.open(str(full), os.O_WRONLY | os.O_CREAT | os.O_APPEND, 0o644)
            try:
                offset = os.lseek(fd, 0, os.SEEK_END)
                view = memoryview(payload)
                written = 0
                while written < len(view):
                    written += os.write(fd, view[written:])
                if self._fsync:
                    os.fsync(fd)
            finally:
                os.close(fd)
        finally:
            fcntl.flock(lock_file.fileno(), fcntl.LOCK_UN)
            lock_file.close()
        return BlockPlacement(offset=offset, length=len(payload))

    def seal(self, path: str) -> int:
        full = self._full_path(path)
        marker = Path(str(full) + ".sealed")
        if not marker.exists():
            with open(marker, "ab"):
                pass
        if self._fsync:
            # Le marqueur doit survivre à un crash : fsync du répertoire.
            dir_fd = os.open(str(full.parent), os.O_RDONLY)
            try:
                os.fsync(dir_fd)
            finally:
                os.close(dir_fd)
        return full.stat().st_size

    def open(self, path: str) -> BinaryIO:
        return open(self._full_path(path), "rb")  # noqa: SIM115 — géré par l'appelant

    def delete(self, session_id: str) -> int:
        base = self._root / session_id
        if not base.exists():
            return 0
        n_files = sum(1 for p in base.rglob("*") if p.is_file())
        shutil.rmtree(base)
        return n_files


class S3RawStore(RawStore):
    """Implémentation S3/MinIO — à venir (hors périmètre de la feature 07).

    Même agencement de clés que ``LocalRawStore`` (``segment_path`` hérité) ;
    un OBJET par segment scellé (l'upload se fait dans ``seal``), les appends
    intermédiaires restant sur un stockage local tampon ou en multipart.
    """

    def append(self, path: str, payload: bytes) -> BlockPlacement:
        raise NotImplementedError("S3RawStore sera implémenté ultérieurement (post-MVP).")

    def seal(self, path: str) -> int:
        raise NotImplementedError("S3RawStore sera implémenté ultérieurement (post-MVP).")

    def open(self, path: str) -> BinaryIO:
        raise NotImplementedError("S3RawStore sera implémenté ultérieurement (post-MVP).")

    def delete(self, session_id: str) -> int:
        raise NotImplementedError("S3RawStore sera implémenté ultérieurement (post-MVP).")


def get_raw_store() -> RawStore:
    """Le ``RawStore`` configuré (local pour l'instant ; réglages feature 07).

    Construit à chaque appel : l'objet ne porte aucun état (racine + flag
    fsync lus depuis les réglages), ce qui rend les tests simples (changer le
    réglage suffit) et évite un singleton périmé.
    """
    from django.conf import settings

    return LocalRawStore(settings.RAW_STORAGE_ROOT, fsync=settings.RAW_STORE_FSYNC)
