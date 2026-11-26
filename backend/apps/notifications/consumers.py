"""Consumers WebSocket de la feature 10.

Authentification par JWT : paramètre de requête ``?token=<access_token>``
(un navigateur ne peut poser d'en-tête ``Authorization`` sur l'objet
``WebSocket``). Le jeton d'accès est vérifié par simplejwt (signature + expiration)
— c'est le même contrôle que les vues REST. Aucun secret n'est jamais écrit
dans les logs.

- ``NotificationsConsumer`` : room ``notifications-{user_id}`` — événements
  ``notification.created`` et ``grant.requested|accepted|revoked`` adressés à
  l'utilisateur courant.
- ``SessionConsumer`` : room ``session-{session_id}`` — ``session.status_changed``,
  ``ingestion.progress`` et la séquence ``analysis.started|progress|succeeded|failed``.
  L'accès est vérifié par ``selectors.can_read_session`` (même contrôle que les
  vues REST).

Battements de cœur : le client émet ``{"type": "ping"}`` toutes les N secondes ;
le serveur répond ``{"type": "pong", "timestamp": ...}`` — un navigateur ne peut
pas poser de frame WS keepalive, ce dialogue est la forme honnête du heartbeat.
"""

from __future__ import annotations

import json
import logging
from urllib.parse import parse_qsl

from asgiref.sync import sync_to_async
from channels.generic.websocket import AsyncWebsocketConsumer
from django.utils import timezone

logger = logging.getLogger(__name__)


async def _authenticate(scope):
    """Résout le ``User`` du jeton JWT passé en paramètre ``token``.

    Retourne ``None`` si le token est absent, invalide ou expiré.
    """
    from rest_framework_simplejwt.exceptions import TokenError
    from rest_framework_simplejwt.tokens import AccessToken

    raw_qs = scope.get("query_string") or b""
    if isinstance(raw_qs, bytes):
        raw_qs = raw_qs.decode("utf-8", "ignore")
    params = dict(parse_qsl(raw_qs, keep_blank_values=True))
    token_raw = params.get("token")
    if not token_raw:
        return None
    try:
        token = AccessToken(token_raw)
        user_id = token.get("user_id")
        if not user_id:
            return None
    except (TokenError, KeyError, TypeError, ValueError):
        return None

    from apps.accounts.models import User

    def _fetch():
        return User.objects.filter(pk=user_id, is_active=True).first()

    return await sync_to_async(_fetch)()


class BaseConsumer(AsyncWebsocketConsumer):
    """Authenticated base : accept, room cleanup, heartbeat ping/pong."""

    async def connect(self):
        user = await _authenticate(self.scope)
        if user is None:
            return await self.close(code=4401)
        self.user = user
        self._group_added = False
        self._room = await self.room_for(user)
        await self.channel_layer.group_add(self._room, self.channel_name)
        self._group_added = True
        await self.accept()

    async def room_for(self, user) -> str:
        raise NotImplementedError

    async def receive(self, text_data=None, bytes_data=None):
        if not text_data:
            return
        try:
            message = json.loads(text_data)
        except json.JSONDecodeError:
            return
        if message.get("type") == "ping":
            await self.send(
                text_data=json.dumps(
                    {"type": "pong", "timestamp": timezone.now().isoformat()}
                )
            )

    async def disconnect(self, code):
        if getattr(self, "_group_added", False) and getattr(self, "_room", None):
            try:
                await self.channel_layer.group_discard(self._room, self.channel_name)
            except Exception:  # noqa: BLE001 — fermeture propre, jamais bloquant
                logger.exception("ws.group_discard_failed", room=self._room)

    # Channels dérive le handler du type de message envoyé sur la room
    # (``session.event`` -> ``session_event``), jamais de ``handle_*``.
    async def notification_event(self, event):
        await self.send(text_data=json.dumps(event["event"]))

    async def session_event(self, event):
        await self.send(text_data=json.dumps(event["event"]))


class NotificationsConsumer(BaseConsumer):
    """File de notifications de l'utilisateur courant."""

    async def room_for(self, user) -> str:
        return f"notifications-{user.pk}"


class SessionConsumer(BaseConsumer):
    """Événements de la séance (vue en temps réel)."""

    async def connect(self):
        user = await _authenticate(self.scope)
        if user is None:
            return await self.close(code=4401)
        self.user = user
        self._session_pk = self.scope["url_route"]["kwargs"]["pk"]

        def _fetch_session():
            from apps.sessions.models import Session

            return Session.objects.select_related("athlete").filter(pk=self._session_pk).first()

        session = await sync_to_async(_fetch_session)()
        if session is None:
            return await self.close(code=4404)

        def _can_read():
            from apps.sessions import selectors

            return selectors.can_read_session(user, session)

        if not await sync_to_async(_can_read)():
            return await self.close(code=4403)

        self._session_pk = str(self._session_pk)
        self._room = f"session-{self._session_pk}"
        self._group_added = False
        await self.channel_layer.group_add(self._room, self.channel_name)
        self._group_added = True
        await self.accept()

    async def room_for(self, user) -> str:  # unused — see connect
        return f"session-{self._session_pk}"
