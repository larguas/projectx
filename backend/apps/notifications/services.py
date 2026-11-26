"""Services de la feature 10 : création de notifications + émission WS.

Deux familles d'événements :

- **Room session** (``session-{session_id}``) — ``session.status_changed``,
  ``ingestion.progress``, ``analysis.started|progress|succeeded|failed`` :
  diffuser aux visiteurs de la séance (attachés à ``/ws/sessions/{id}/``).
- **Room notification** (``notifications-{user_id}``) — ``notification.created``
  et ``grant.requested|accepted|revoked`` : diffuser à l'utilisateur destiné.

Les émissions sont **best-effort** (un échec d'envoi de la room ne doit jamais
casser l'opération métier ; le statut/données sont la source de vérité — le
frontend ré-interroge) et doivent être enregistrées **après commit** de leur
transaction (``transaction.on_commit``) par les appelants.
"""

from __future__ import annotations

from asgiref.sync import async_to_sync
from channels.layers import get_channel_layer
from django.db import models
from django.utils import timezone

import structlog

from apps.notifications.models import Notification

logger = structlog.get_logger(__name__)

HEARTBEAT_INTERVAL_SECONDS = 25


def session_room(session_id) -> str:
    return f"session-{session_id}"


def notification_room(user_id) -> str:
    return f"notifications-{user_id}"


def _message(event_type: str, payload: dict | None = None) -> dict:
    """Enveloppe d'un événement diffusé sur une room."""
    return {"type": event_type, "timestamp": timezone.now().isoformat(), **(payload or {})}


def _send_group(room: str, wrapper_type: str, event_type: str, payload: dict | None = None) -> None:
    """Envoie un événement à tous les abonnés de la room (best-effort)."""
    layer = get_channel_layer()
    if layer is None:
        logger.warning("realtime.no_channel_layer", room=room)
        return
    try:
        async_to_sync(layer.group_send)(
            room,
            {"type": wrapper_type, "event": _message(event_type, payload)},
        )
    except Exception:  # noqa: BLE001 — l'envoi est un best-effort observé
        logger.exception("realtime.send_failed", room=room, event_type=event_type)


def emit_session_event(session_id, event_type: str, payload: dict | None = None) -> None:
    """Diffuse un événement de séance aux visiteurs de la séance."""
    _send_group(
        session_room(session_id),
        "session.event",
        event_type,
        {"session_id": str(session_id), **(payload or {})},
    )


def emit_user_event(user_id, event_type: str, payload: dict | None = None) -> None:
    """Diffuse un événement à la file de notifications d'un utilisateur."""
    _send_group(notification_room(user_id), "notification.event", event_type, payload)


def serialize_notification(notification: Notification) -> dict:
    return {
        "id": str(notification.id),
        "type": notification.type,
        "title": notification.title,
        "message": notification.message,
        "object_type": notification.object_type,
        "object_id": str(notification.object_id) if notification.object_id else None,
        "read_at": notification.read_at.isoformat() if notification.read_at else None,
        "created_at": notification.created_at.isoformat(),
    }


def create_notification(
    user,
    *,
    type: str,
    title: str,
    message: str = "",
    object_type: str = "",
    object_id=None,
) -> Notification | None:
    """Crée une notification + diffuse ``notification.created`` à l'utilisateur.

    Retourne la notification créée, ou ``None`` si la création a échoué
    (best-effort : un échec ne doit jamais casser l'opération métier).
    """
    try:
        notification = Notification.objects.create(
            user=user,
            type=type,
            title=title,
            message=message,
            object_type=object_type,
            object_id=object_id,
        )
    except Exception:  # noqa: BLE001 — le centre de notifications ne doit jamais bloquer
        logger.exception("notifications.create_failed", user_id=getattr(user, "pk", None))
        return None
    emit_user_event(
        notification.user_id,
        "notification.created",
        {"notification": serialize_notification(notification)},
    )
    return notification


def session_audience_users(session) -> list:
    """Utilisateurs destinataires des notifications d'une séance.

    Le propriétaire du profil + les bénéficiaires d'un grant actif portant le
    scope ``sessions:read`` (coach OU membre d'une équipe). Un superadmin n'est
    PAS destinataire (hors périmètre de ce centre).
    """
    from apps.accounts.models import User
    from apps.teams.models import AccessGrant, TeamMembership
    from core import access, scopes

    athlete = session.athlete
    recipients = {athlete.user_id}
    qs = (
        AccessGrant.objects.filter(athlete=athlete, status=AccessGrant.Status.ACTIVE)
        .filter(models.Q(expires_at__isnull=True) | models.Q(expires_at__gt=timezone.now()))
        .select_related("grantee_coach__user", "grantee_team")
    )
    for grant in qs:
        if grant.grantee_type == AccessGrant.GranteeType.COACH:
            coach_user = getattr(grant.grantee_coach, "user", None)
            if (
                coach_user is not None
                and access.can_access_athlete(coach_user, athlete, scopes.SESSIONS_READ.name)
            ):
                recipients.add(coach_user.pk)
        elif grant.grantee_type == AccessGrant.GranteeType.TEAM:
            team = grant.grantee_team
            if team is None:
                continue
            for membership in TeamMembership.objects.filter(
                team=team, status=TeamMembership.Status.ACTIVE
            ).select_related("user"):
                membership_user = membership.user
                if access.can_access_athlete(
                    membership_user, athlete, scopes.SESSIONS_READ.name
                ):
                    recipients.add(membership_user.pk)

    return list(User.objects.filter(pk__in=recipients))


def notify_session_audience(
    session,
    *,
    type: str,
    title: str,
    message: str = "",
    object_id=None,
) -> list:
    """Crée une notification pour chaque utilisateur lisible de la séance."""
    recipients = []
    for user in session_audience_users(session):
        created = create_notification(
            user,
            type=type,
            title=title,
            message=message,
            object_type=Notification.ObjectType.SESSION,
            object_id=object_id if object_id is not None else session.pk,
        )
        if created is not None:
            recipients.append(created)
    return recipients
