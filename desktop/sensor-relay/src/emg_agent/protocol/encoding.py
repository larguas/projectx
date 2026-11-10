"""Encodage des blocs pour l'envoi au backend (protocole v1.0).

Format par défaut : **JSON + gzip** — ``PROTOCOL.md`` §2 décide « JSON avec
``Content-Encoding: gzip`` accepté et recommandé », le format binaire compact
n'étant justifié que si un spike montre que le JSON ne suffit pas.

L'encodage binaire n'est donc **pas implémenté** : ``SENSOR_FINDINGS.md`` (spike
06b) documente toutes les mesures comme « inconnu », rien ne justifie
``application/x-emg-block`` à ce stade. Un stub documenté (``BinaryEncoder``)
garde l'interface prête pour un éventuel format binaire ultérieur.
"""

from __future__ import annotations

import gzip
import json
from abc import ABC, abstractmethod
from typing import Any, ClassVar, cast

from emg_agent.protocol.models import Block


class BlockEncoder(ABC):
    """Interface d'encodage d'un bloc en octets prêts à être envoyés.

    Les attributs ``content_type`` / ``content_encoding`` décrivent les en-têtes
    HTTP que le transport (P07) doit poser sur le corps produit par ``encode``.
    """

    #: En-tête ``Content-Type`` du corps.
    content_type: ClassVar[str] = "application/octet-stream"
    #: En-tête ``Content-Encoding`` (``None`` si le corps n'est pas encodé).
    content_encoding: ClassVar[str | None] = None

    @abstractmethod
    def encode(self, block: Block) -> bytes:
        """Encode un bloc en octets (corps HTTP)."""


class JsonGzipEncoder(BlockEncoder):
    """JSON au format fil, compressé en gzip — encodage par défaut.

    Le corps est ``block.to_wire()`` sérialisé en JSON compact :
    exactement la forme validée par ``schema.validate_block()`` et attendue par
    le backend (envoi avec ``Content-Type: application/json`` +
    ``Content-Encoding: gzip``, cf. ``PROTOCOL.md`` §2).

    L'en-tête gzip est écrit avec ``mtime=0`` : le corps est **déterministe**
    pour un bloc donné, ce qui sert l'idempotence backend (même séquence + même
    contenu = doublon accepté) et les tests d'aller-retour.
    """

    content_type: ClassVar[str] = "application/json"
    content_encoding: ClassVar[str | None] = "gzip"

    def __init__(self, compresslevel: int = 9) -> None:
        if not 1 <= compresslevel <= 9:
            raise ValueError(f"compresslevel hors bornes : {compresslevel}")
        self._compresslevel = compresslevel

    def encode(self, block: Block) -> bytes:
        payload = json.dumps(
            block.to_wire(),
            separators=(",", ":"),
            ensure_ascii=False,
        ).encode("utf-8")
        return gzip.compress(payload, mtime=0, compresslevel=self._compresslevel)


def decode_json_gzip(payload: bytes) -> dict[str, Any]:
    """Décode un corps produit par :class:`JsonGzipEncoder` (gzip → JSON).

    Fourni pour les tests d'aller-retour et le faux backend (P07).
    """
    return cast("dict[str, Any]", json.loads(gzip.decompress(payload).decode("utf-8")))


class BinaryEncoder(BlockEncoder):
    """Stub documenté : l'encodage binaire n'est pas implémenté.

    ``PROTOCOL.md`` §2 réserve le format binaire (``Content-Type:
    application/x-emg-block``) au cas où un spike montrerait que le JSON ne
    suffit pas ; ``SENSOR_FINDINGS.md`` ne documente aucun format de paquet
    capteur (toutes les mesures « inconnu »). Si un spike ultérieur fournit un
    vrai format binaire, implémenter :meth:`encode` ici sans changer
    l'interface ni le reste du code.
    """

    content_type: ClassVar[str] = "application/x-emg-block"

    def encode(self, block: Block) -> bytes:  # pragma: no cover — stub volontaire
        raise NotImplementedError(
            "encodage binaire non implémenté : SENSOR_FINDINGS.md ne documente aucun "
            "format de paquet capteur (PROTOCOL.md §2 le réserve à un constat de spike)"
        )
