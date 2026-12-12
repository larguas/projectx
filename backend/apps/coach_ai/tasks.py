"""Tâches Celery de la feature 16 : exécution des travaux du Coach IA.

``coach_ai.run_job`` consomme un ``AiJob`` en file (état ``queued``) et pilote
le pipeline complet (payload → LLM → validation → réparation → persistance),
délégué à ``services.run_job``. Timeout soft/hard passé à la mise en file
(``AI_COACH_JOB_TIMEOUT_SECONDS``) : le dépassement mappe sur l'échec de
travail ``ai_timeout`` (jamais d'exception propageée au worker).
"""

import structlog
from celery import shared_task

from core.tasks import RequestIDTask

logger = structlog.get_logger(__name__)


@shared_task(bind=True, base=RequestIDTask, name="coach_ai.run_job")
def run_job(self, job_pk: str) -> None:
    """Exécute un travail du Coach IA (voir ``services.run_job``)."""
    from apps.coach_ai.services import run_job as _run_job

    logger.info("coach_ai.task_started", job_id=job_pk)
    _run_job(job_pk)
