"""Tâches Celery de la feature 09 (app ``analytics``).

- ``run_analysis`` : exécute le pipeline d'un run. IDEMPOTENTE (un run réussi
  n'est jamais rejoué ; une relance ré-écrit les résultats du run, jamais ceux
  d'un autre). Les erreurs métier sont absorbées par ``execute_run`` (run
  ``failed`` + message explicite) ; seules les pannes transitoires de base de
  données déclenchent un retry (backoff exponentiel, ``ANALYTICS_RUN_MAX_RETRIES``).
- ``dispatch_analysis_after_finalize`` : deuxième maillon du chaînage Celery
  ``finalize_session_data | dispatch_analysis_after_finalize`` branché sur le
  hook ``on_session_completed`` — reçoit le résultat de la finalisation et crée
  le run automatique.

Queue dédiée ``processing`` (routage ``analytics.*``), ``acks_late`` + prefetch
1 : un run en cours est réexpédié après crash du worker, sans doublon de
résultats grâce à l'idempotence. Propagation du request_id via les headers
(base ``core.tasks.RequestIDTask``).
"""

import structlog
from celery import shared_task
from django.conf import settings
from django.db import DatabaseError

from core.tasks import RequestIDTask

logger = structlog.get_logger(__name__)


@shared_task(
    bind=True,
    base=RequestIDTask,
    name="analytics.run_analysis",
    max_retries=settings.ANALYTICS_RUN_MAX_RETRIES,
)
def run_analysis(self, run_pk: str) -> dict:
    """Exécute le pipeline d'analyse du run ``run_pk`` (idempotent)."""
    from apps.analytics.models import AnalysisRun
    from apps.analytics.services import execute_run, record_run_completion

    try:
        run = AnalysisRun.objects.filter(pk=run_pk).select_related("session").first()
        if run is None:
            # Run supprimé entre l'expédition et l'exécution : rien à faire.
            return {"run_id": run_pk, "skipped": "run_not_found"}
        execute_run(run)
        record_run_completion(run)
    except DatabaseError as exc:
        # Panne transitoire (connexion, verrou...) : retry avec backoff.
        raise self.retry(exc=exc, countdown=30 * (self.request.retries + 1)) from None
    return {"run_id": str(run.pk), "status": run.status}


@shared_task(bind=True, base=RequestIDTask, name="analytics.dispatch_after_finalize")
def dispatch_analysis_after_finalize(self, finalize_result: dict) -> dict:
    """Crée le run automatique après finalisation réussie des fichiers bruts.

    Deuxième maillon du chaînage Celery : reçoit en argument positionnel le
    RÉSULTAT de ``finalize_session_data`` (dict avec ``session_id``). Si la
    finalisation a échoué, la chaîne s'arrête — aucun run sans fichiers
    consolidés. Un échec d'expédition du run est absorbé ici (le run reste
    créable manuellement via l'API ; l'état de la séance n'est jamais touché).
    """
    from apps.analytics import services

    session_id = (finalize_result or {}).get("session_id")
    if not session_id:
        return {"skipped": "no_session_id"}
    try:
        run = services.create_auto_run(str(session_id))
    except Exception:  # noqa: BLE001 — observé, jamais bloquant (cf. hook f. 06)
        logger.exception("analytics.auto_run_failed", session_id=session_id)
        return {"session_id": str(session_id), "skipped": "auto_run_failed"}
    return {"run_id": str(run.pk)}
