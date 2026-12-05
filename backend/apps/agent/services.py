"""Services du relay (P19) : battements, acks, émissions de présence.

Tout passe par le registre en mémoire de ``apps.agent.registry`` ; les émissions
user-adressées passent par ``apps.notifications.services.emit_user_event``
(room ``notifications-{user_id}``) ; les événements de séance passent par
``emit_session_event`` (room ``session-{session_id}``).

Réglages de temps (secondes) :
- ``START_TIMEOUT`` : 8 s pour ``session.start`` (le relay connecte + pipeline) ;
- ``PAUSE_TIMEOUT`` / ``RESUME_TIMEOUT`` : 10 s ;
- ``STOP_TIMEOUT`` : 30 s pour ``session.stop`` (vidange outbox) — honnête, le
  relay peut rester bloqué ;
- ``CANCEL_TIMEOUT`` : 8 s (best-effort).
"""

from __future__ import annotations

import logging
from datetime import datetime
from typing import Optional

from asgiref.sync import async_to_sync
from channels.layers import get_channel_layer

from apps.agent.registry import get_registry

logger = logging.getLogger(__name__)

START_TIMEOUT = 8.0
PAUSE_TIMEOUT = 10.0
RESUME_TIMEOUT = 10.0
STOP_TIMEOUT = 30.0
CANCEL_TIMEOUT = 8.0


class CommandResult:
    def __init__(self, ok: bool, payload: Optional[dict] = None):
        self.ok = ok
        self.payload = payload or {}

    @property
    def pending_blocks(self) -> Optional[int]:
        value = self.payload.get("pending_blocks")
        return value if isinstance(value, int) else None


async def _group_send(group: str, message: dict) -> None:
    await get_channel_layer().group_send(group, message)


def send_session_command(
    device_id: str,
    event_type: str,
    session_id: str,
    relay_id: str,
    timeout: float,
    extra: Optional[dict] = None,
) -> CommandResult:
    """Envoie une commande WS au relay qui possède le capteur et attend l'ack.

    Retourne ``CommandResult(ok=False)`` si le relay est absent/hors ligne ou si
    l'ack n'arrive pas dans le délai — l'appelant lève ``sensor_offline``.
    """
    registry = get_registry()
    # Enregistrement de l'ack AVANT l'envoi : un ack rapide ne doit pas être perdu.
    pending = registry.register_pending_ack(relay_id, session_id, event_type)
    command = {"type": event_type, "session_id": session_id, "device_id": device_id}
    if extra:
        command.update(extra)
    try:
        async_to_sync(_group_send)(
            f"agent-{relay_id}", {"type": "session.command", "payload": command}
        )
    except Exception:  # noqa: BLE001 — le canal ne doit jamais casser la transition
        logger.exception("agent.send_failed", device_id=device_id, event=event_type)
        registry.pop_pending_ack(relay_id, session_id, event_type)
        return CommandResult(False)
    ok, payload = pending.wait(timeout)
    registry.pop_pending_ack(relay_id, session_id, event_type)
    if not ok:
        return CommandResult(False)
    return CommandResult(True, payload)


def device_relay_id(device_id: str) -> Optional[str]:
    """Retourne le ``relay_id`` fraîchement connecté pour ce capteur, ou ``None``."""
    st = get_registry().get_device(device_id)
    if st is None:
        return None
    if not st.is_connected(datetime.now()):
        return None
    return st.relay_id


def device_audience_user_ids(device_id: str) -> list[int]:
    """Propriétaire du capteur + utilisateurs autorisés par un grant ``devices:read``."""
    from apps.accounts.models import User
    from apps.athletes.models import AthleteProfile
    from apps.devices.models import Device
    from core import access, scopes

    device = Device.objects.filter(pk=device_id).first()
    if device is None:
        return []
    recipients = {device.owner_id}
    profile = AthleteProfile.objects.filter(user_id=device.owner_id).first()
    if profile is not None:
        from django.contrib.auth import get_user_model

        User_ = get_user_model()
        for user in User_.objects.filter(is_active=True).exclude(pk=device.owner_id):
            if access.can_access_athlete(user, profile, scopes.DEVICES_READ.name):
                recipients.add(user.pk)
    return list(User.objects.filter(pk__in=recipients).values_list("pk", flat=True))


def apply_status_message(relay_id: str, devices: list[dict], session: Optional[dict]) -> list[dict]:
    """Applique un battement ``agent.status`` et diffuse les transitions de présence.

    Retourne la liste des événements émis (pour les tests).
    """
    registry = get_registry()
    touched = registry.update_status(relay_id, devices or [], session)
    events: list[dict] = []
    for st, before in touched:
        if before["connected"] != st.connected:
            payload = {
                "device_id": st.device_id,
                "connected": st.connected,
                "battery_level": st.battery_level,
                "quality": st.quality,
                "acquisition_state": st.acquisition_state,
                "session_id": st.session_id,
            }
            _emit_device_event(st.device_id, payload)
            events.append({"type": "device.connection_changed", **payload})
    return events


def _emit_device_event(device_id: str, payload: dict) -> None:
    """Diffuse ``device.connection_changed`` au room de chaque utilisateur autorisé."""
    from apps.notifications.services import emit_user_event

    for user_id in device_audience_user_ids(device_id):
        emit_user_event(user_id, "device.connection_changed", payload)


def emit_session_acquisition_event(session_id, event_type: str, payload: Optional[dict] = None) -> None:
    """Émission dans la room de la séance (``session-{id}``)."""
    from apps.notifications.services import emit_session_event

    emit_session_event(str(session_id), event_type, payload)


def emit_device_connection_changed(device_id: str, connected: bool, battery_level=None, acquisition_state=None, session_id=None) -> None:
    """Émission explicite de ``device.connection_changed`` (ex. disconnect de relay)."""
    payload = {
        "device_id": device_id,
        "connected": connected,
        "battery_level": battery_level,
        "quality": None,
        "acquisition_state": acquisition_state,
        "session_id": session_id,
    }
    _emit_device_event(device_id, payload)
