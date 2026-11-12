"""P07 — Vérification de la version du protocole au démarrage.

``GET /api/v1/protocol/`` (public) :

- version parlée sous le minimum supporté → **blocage** (``ProtocolTooOld``
  avec message et ``upgrade_url``) ;
- version dépréciée, ou en-têtes de réponse ``Deprecation`` / ``Sunset``
  → avertissement non bloquant (retourné dans le résultat + log).
"""

from __future__ import annotations

from dataclasses import dataclass, field

import structlog

from emg_agent.protocol.versions import PROTOCOL_VERSION
from emg_agent.transport.client import BackendClient, ProtocolInfo, ProtocolTooOld


def version_key(version: str) -> tuple[int, ...]:
    """Clé de tri pour une version ``"1.10"`` → ``(1, 10)`` (suffixe ignoré)."""
    parts: list[int] = []
    for part in version.split("."):
        digits = ""
        for char in part:
            if char.isdigit():
                digits += char
            else:
                break
        parts.append(int(digits) if digits else 0)
    return tuple(parts) or (0,)


@dataclass(slots=True)
class ProtocolCheckResult:
    """Résultat de la vérification (partie non bloquante)."""

    info: ProtocolInfo
    deprecated: bool = False
    warnings: list[str] = field(default_factory=list)


def evaluate_protocol(info: ProtocolInfo, headers: dict[str, str]) -> ProtocolCheckResult:
    """Évaluation pure de ``/protocol/`` (clés d'en-têtes en minuscules)."""
    if version_key(PROTOCOL_VERSION) < version_key(info.min_supported):
        raise ProtocolTooOld(
            f"Version de protocole {PROTOCOL_VERSION} inférieure au minimum "
            f"supporté ({info.min_supported}) : mise à jour requise.",
            min_version=info.min_supported,
            current_version=PROTOCOL_VERSION,
            upgrade_url=info.upgrade_url,
        )
    warnings: list[str] = []
    deprecated = PROTOCOL_VERSION in info.deprecated_versions
    if deprecated:
        warnings.append(f"Version de protocole {PROTOCOL_VERSION} dépréciée.")
    if "deprecation" in headers:
        warnings.append(f"En-tête Deprecation : {headers['deprecation']}")
    if "sunset" in headers:
        warnings.append(f"En-tête Sunset : {headers['sunset']}")
    return ProtocolCheckResult(info=info, deprecated=deprecated, warnings=warnings)


async def check_protocol(client: BackendClient) -> ProtocolCheckResult:
    """Vérification au démarrage : ``/protocol/`` + règles (bloquant sous le minimum)."""
    logger = structlog.get_logger()
    info, headers = await client.protocol_with_headers()
    result = evaluate_protocol(info, headers)
    for warning in result.warnings:
        logger.warning("protocol_check.avertissement", message=warning)
    if not result.warnings:
        logger.info(
            "protocol_check.ok",
            current_version=PROTOCOL_VERSION,
            min_supported=info.min_supported,
        )
    return result
