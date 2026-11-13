"""P13 — Sentry optionnel (désactivé par défaut, opt-in explicite).

L'activation n'a lieu que si ``Settings.sentry_dsn`` est renseigné. La
dépendance ``sentry-sdk`` est optionnelle (import différé) : sans elle, un
avertissement est journalisé et le daemon continue sans télémétrie.

Les champs sensibles (jetons, mots de passe, en-têtes d'autorisation,
échantillons) sont masqués par :func:`mask_sensitive_event` avant tout
envoi — fonction pure, testée sans le SDK.
"""

from __future__ import annotations

from typing import Any

import structlog

logger = structlog.get_logger()

#: Clés dont la valeur n'est jamais transmise (insensible à la casse).
SENSITIVE_KEYS: frozenset[str] = frozenset(
    {
        "token",
        "access_token",
        "refresh_token",
        "password",
        "passwd",
        "secret",
        "authorization",
        "api_key",
        "apikey",
        "samples",
        "payload",
    }
)

_MASKED: str = "***masked***"


def mask_sensitive_event(event: dict[str, Any]) -> dict[str, Any]:
    """Copie de ``event`` avec les valeurs des clés sensibles masquées.

    Parcourt l'événement en profondeur (breadcrumbs, en-têtes HTTP, extra…).
    """
    masked = _mask(dict(event))
    assert isinstance(masked, dict)
    return masked


def _mask(node: Any) -> Any:
    if isinstance(node, dict):
        return {
            key: (_MASKED if _is_sensitive(key) else _mask(value)) for key, value in node.items()
        }
    if isinstance(node, list):
        return [_mask(item) for item in node]
    return node


def _is_sensitive(key: object) -> bool:
    return isinstance(key, str) and key.lower() in SENSITIVE_KEYS


def init_sentry(dsn: str | None, *, release: str | None = None) -> bool:
    """Active Sentry si un DSN est fourni explicitement.

    Renvoie ``True`` si la télémétrie est activée, ``False`` sinon (défaut).
    """
    if not dsn:
        return False
    try:
        import sentry_sdk
    except ImportError:
        logger.warning(
            "sentry.dsn_sans_sdk",
            detail="EMGAGENT_SENTRY_DSN défini mais sentry-sdk absent (uv add sentry-sdk).",
        )
        return False
    sentry_sdk.init(dsn=dsn, release=release, before_send=_before_send)
    logger.info("sentry.active")
    return True


def _before_send(event: dict[str, Any], hint: dict[str, Any]) -> dict[str, Any] | None:
    del hint  # non utilisé : le masquage ne dépend que de l'événement
    return mask_sensitive_event(event)
