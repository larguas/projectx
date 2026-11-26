"""Tâches Celery de l'app ``privacy`` (feature 14 — export RGPD).

``privacy.generate_export`` construit le zip des données personnelles de
l'utilisateur (profil + profils sportifs + séances [métadonnées] + partages +
consentements + [audit si ``include_audit``]), l'écrit dans le stockage via le
FileField (``privacy.PrivacyExport.file``), puis passe le job à ``completed`` +
``finished_at``. Toute exception → statut ``failed`` + message lisible
(``PrivacyExport.error``) — la task ne lève jamais hors de sa propre réponse.
"""

from __future__ import annotations

import structlog
from celery import shared_task
from django.core.exceptions import ValidationError
from django.core.files.base import ContentFile
from django.utils import timezone

from apps.privacy.services import build_export_zip, export_filename
from core.tasks import RequestIDTask

logger = structlog.get_logger(__name__)


def _failure_message(exc: Exception) -> str:
    code = getattr(exc, "code", None)
    message = getattr(exc, "message", None) or str(exc)
    return f"[{code}] {message}" if code else message


@shared_task(bind=True, base=RequestIDTask, name="privacy.generate_export")
def generate_export(self, export_pk: str) -> dict:
    """Génère le zip d'export ; ``{"export_id", "status"}`` (skip si job absent)."""
    from apps.privacy.models import PrivacyExport

    try:
        export = PrivacyExport.objects.filter(pk=export_pk).select_related("user").first()
    except ValidationError:
        return {"export_id": export_pk, "skipped": "invalid_export_id"}
    if export is None:
        return {"export_id": export_pk, "skipped": "export_not_found"}

    # --- Étape 1 : processing + started_at.
    try:
        export.status = PrivacyExport.Status.PROCESSING
        export.started_at = timezone.now()
        export.error = ""
        export.save(update_fields=["status", "started_at", "error"])

        # --- Étape 2 : construction + écriture.
        payload = build_export_zip(export.user, include_audit=export.include_audit)
        filename = export_filename(export.user_id)
        export.file.save(filename, ContentFile(payload), save=False)

        # --- Étape 3 : completed + finished_at.
        export.status = PrivacyExport.Status.COMPLETED
        export.finished_at = timezone.now()
        export.save(update_fields=["status", "file", "finished_at"])
        return {"export_id": export_pk, "status": export.status}

    except Exception as exc:  # noqa: BLE001 — toute exception → FAILED (best-effort)
        logger.exception("privacy.generate_export.failed", export_id=export_pk)
        try:
            export.status = PrivacyExport.Status.FAILED
            export.error = _failure_message(exc)
            export.finished_at = timezone.now()
            export.save(update_fields=["status", "error", "finished_at"])
        except Exception:  # noqa: BLE001 — consigner l'échec ne doit pas masquer l'erreur
            logger.exception("privacy.generate_export.failure_record_failed", export_id=export_pk)
        return {"export_id": export_pk, "status": PrivacyExport.Status.FAILED}
