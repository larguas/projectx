"""Tâches Celery de la feature 07 (app ``measurements``).

``finalize_session_data`` est déclenchée par le hook ``on_session_completed``
(feature 06) APRÈS le commit de la transition : un échec d'envoi ne doit jamais
casser l'état de la séance (le point d'appel logge et continue ; ici, l'échec
d'exécution est propagé au worker pour sa politique de retry).

Propagations de contexte : ``headers={"request_id": ...}`` transmis par le
producteur, liés aux logs structlog par la base ``core.tasks.RequestIDTask``.
"""

from celery import shared_task

from core.tasks import RequestIDTask


@shared_task(bind=True, base=RequestIDTask, name="measurements.finalize_session_data")
def finalize_session_data(self, session_pk: str) -> dict:
    """Consolide les données brutes d'une séance terminée (feature 07).

    Par ``(device, data_type)`` : relecture des segments par offset, écriture
    du fichier ``.npz`` consolidé, mise à jour de ``RawFile``, vérification des
    séquences manquantes, scellement des segments ; recalcul final de
    ``SessionDevice.clock_offset_ms``. Idempotente (re-finalisation = mise à
    jour). Cf. ``apps.measurements.services.finalize_session``.
    """
    from apps.measurements import services
    from apps.sessions.models import Session

    session = Session.objects.filter(pk=session_pk).first()
    if session is None:
        # La séance a été supprimée entre la transition et l'exécution : rien
        # à consolider (les données brutes sont orphelines — purge future).
        return {"session_id": session_pk, "skipped": "session_not_found"}
    return services.finalize_session(session)
