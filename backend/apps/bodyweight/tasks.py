"""Tâches Celery de la feature 15 : rappels de pesée périodiques.

``bodyweight.send_checkin_reminders`` est planifiée par celery-beat
(``CELERY_BEAT_SCHEDULE``, une fois par jour à 08:00 UTC — première introduction
de beat dans la plateforme). Elle notifie les sportifs dont la pesée est due
selon la fréquence de leur plan ; l'idempotence (``last_reminder_at``) garantit
qu'aucun sportif n'est rappelé en dessous de son intervalle, même si la tâche
tourne plusieurs fois dans la journée.
"""

import structlog
from celery import shared_task

from core.tasks import RequestIDTask

logger = structlog.get_logger(__name__)


@shared_task(bind=True, base=RequestIDTask, name="bodyweight.send_checkin_reminders")
def send_checkin_reminders(self) -> int:
    """Notifie les sportifs dont la pesée est due (voir ``services``)."""
    from apps.bodyweight.services import send_due_checkin_reminders

    return send_due_checkin_reminders()
