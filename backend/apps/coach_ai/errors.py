"""Erreur métier du Coach IA — code stable + statut HTTP + message.

Le format de réponse reste celui de ``core.exceptions.error_response``
(``{"error": {code, message, details}}``) ; les vues traduisent via
``error_response``. Les codes sont documentés dans ``docs/16-coach-ai.md``.
"""

from __future__ import annotations

#: Code stable → statut HTTP par défaut (sauf mention contraire dans le doc).
_ERROR_STATUS: dict[str, int] = {
    "ai_not_configured": 503,
    "consent_required": 403,
    "owner_only": 403,
    "not_found": 404,
    "no_session": 404,
    "busy": 409,
    "cap_reached": 429,
    "not_pending": 409,
    "stale": 409,
    "no_workouts": 409,
    "not_undoable": 409,
    "invalid_input": 400,
    "consent_version": 400,
    "message_too_long": 400,
    "payload_too_large": 500,
}


class CoachAiError(Exception):
    """Erreur métier du Coach IA.

    Args:
        code: identifiant stable machine-readable (voir ``_ERROR_STATUS``).
        message: message lisible (français — le frontend localize l'affichage
            via le code quand il le connaît).
        status: statut HTTP explicite ; sinon déduit de ``_ERROR_STATUS``.
    """

    def __init__(
        self,
        code: str,
        message: str,
        *,
        status: int | None = None,
        details: object = None,
    ):
        super().__init__(message)
        self.code = code
        self.message = message
        self.status = status or _ERROR_STATUS.get(code, 400)
        self.details = details


def status_for(code: str) -> int:
    """Statut HTTP associé à un code d'erreur (défaut 400)."""
    return _ERROR_STATUS.get(code, 400)
