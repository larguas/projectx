"""Politique de version du protocole d'acquisition (feature 07).

Les versions du protocole sont des chaînes ``« majeure.minore »`` (ex. ``"1.0"``)
— cf. ``shared/protocol/PROTOCOL.md`` §4 et ``block.schema.json`` :

- schéma STRICT (``additionalProperties: false``) : un nouveau champ optionnel
  impose une **mineure** (``1.0 → 1.1``), un changement de sémantique ou une
  suppression de champ impose une **majeure** ;
- politique de dépréciation : une version reste supportée au moins UN cycle de
  release majeur après son remplacement, avec en-têtes ``Deprecation``/``Sunset``
  et avertissement dans le corps pendant cette période.

Règles appliquées (cf. ``docs/07-ingestion.md``) :

- version absente (en-tête ``X-Protocol-Version`` manquant) : tolérée, traitée
  comme la version courante — choix documenté pour les outils d'import et les
  clients existants qui ne portent pas encore l'en-tête ;
- version inférieure à ``PROTOCOL_MIN_SUPPORTED`` : ``426 Upgrade Required`` ;
- version dans ``PROTOCOL_DEPRECATED`` : acceptée, avec en-têtes de dépréciation.

Traçabilité : la MAJEURE de la version cliente est enregistrée sur la séance
(``Session.protocol_version``, entier) à l'ingestion — le champ porte la majeure
seule (l'évolution mineure d'une même majeure n'est pas une rupture de contrat
pour le stockage ; la version exacte reste visible dans ``metadata`` des blocs).
"""

from __future__ import annotations

import re
from dataclasses import dataclass

_VERSION_RE = re.compile(r"^(\d+)\.(\d+)$")


@dataclass(frozen=True)
class VersionDecision:
    """Résultat de l'application de la politique à une version cliente.

    ``action`` :
    - ``"ok"`` : acceptée sans réserve (version courante ou mineure supérieure) ;
    - ``"deprecated"`` : acceptée mais dépréciée (en-têtes + avertissement) ;
    - ``"upgrade_required"`` : refusée — réponse ``426 Upgrade Required``.

    ``version`` est la version parsée (``None`` si le client n'envoie pas
    d'en-tête — toléré, traité comme la version courante).
    """

    action: str
    version: tuple[int, int] | None = None
    reason: str = ""


def parse_version(value: object) -> tuple[int, int]:
    """Parse ``« majeure.minore »`` en ``(int, int)``.

    Lève ``ValueError`` pour toute valeur non conforme (le format est figé par
    le contrat — pas de tolérance : une version illisible ne peut être ni
    acceptée ni comparée).
    """
    match = _VERSION_RE.match(str(value).strip())
    if match is None:
        raise ValueError(
            f"Version de protocole invalide : {value!r} (format « majeure.minore » attendu)."
        )
    return int(match.group(1)), int(match.group(2))


def format_version(version: tuple[int, int]) -> str:
    """Forme canonique ``« majeure.minore »`` d'une version parsée."""
    return f"{version[0]}.{version[1]}"


def major_of(value: object) -> int:
    """La MAJEURE de la version (c'est elle qui est stockée sur la séance)."""
    return parse_version(value)[0]


def decide(
    raw_version: str | None,
    *,
    current: str,
    min_supported: str,
    deprecated: list[str],
) -> VersionDecision:
    """Applique la politique de version à l'en-tête ``X-Protocol-Version``.

    Args:
        raw_version : valeur brute de l'en-tête (``None`` si absent).
        current / min_supported : réglages ``PROTOCOL_CURRENT`` /
            ``PROTOCOL_MIN_SUPPORTED`` (format « majeure.minore »).
        deprecated : versions dépréciées mais acceptées (réglage
            ``PROTOCOL_DEPRECATED``, liste de chaînes).

    Returns:
        ``VersionDecision`` — jamais d'exception : une valeur illisible est
        elle-même un motif de ``426`` (le client doit se mettre à jour ou
        corriger son en-tête).
    """
    if raw_version is None or str(raw_version).strip() == "":
        return VersionDecision(action="ok", version=None, reason="header_absent")

    try:
        version = parse_version(raw_version)
    except ValueError as exc:
        return VersionDecision(action="upgrade_required", version=None, reason=str(exc))

    if version < parse_version(min_supported):
        return VersionDecision(
            action="upgrade_required",
            version=version,
            reason=f"below_minimum:{format_version(version)}<{min_supported}",
        )

    deprecated_set = {str(v).strip() for v in deprecated}
    if format_version(version) in deprecated_set:
        return VersionDecision(action="deprecated", version=version, reason="deprecated")

    return VersionDecision(action="ok", version=version, reason="supported")
