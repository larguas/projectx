"""Consumer WebSocket du relay (P19).

Le relay (desktop) initie la connexion ``/ws/agent/?token=<access_token>``
(authentification JWT, comme les autres consommateurs). Il :

- envoie ``agent.register`` avec son libellé et la liste de ses capteurs
  (identifiants backend ``device_id``) ;
- envoie ``agent.status`` périodiquement (battement ~2 s, configurable côté
  relay) — état ``connected``, ``battery_level``, ``quality``, ``acquisition_state`` ;
- attend les commandes ``session.start|pause|resume|stop`` via le channel-layer
  (group ``agent-{relay_id}``) ;
- répond ``agent.ack`` une fois la commande exécutée — le backend attend
  cet ack (borné) avant de valider la transition / l'ingestion.

Le backend n'envoie JAMAIS de commandes sans réception préalable du battement.
"""

from __future__ import annotations

import json
import logging
import uuid
from urllib.parse import parse_qsl

from asgiref.sync import sync_to_async
from channels.generic.websocket import AsyncWebsocketConsumer
from django.utils import timezone

logger = logging.getLogger(__name__)


async def _authenticate(scope):
    from rest_framework_simplejwt.exceptions import TokenError
    from rest_framework_simplejwt.tokens import AccessToken

    raw_qs = scope.get("query_string") or b""
    if isinstance(raw_qs, bytes):
        raw_qs = raw_qs.decode("utf-8", "ignore")
    token = dict(parse_qsl(raw_qs, keep_blank_values=True)).get("token")
    if not token:
        return None
    try:
        token = AccessToken(token)
        user_id = token.get("user_id")
        if not user_id:
            return None
    except (TokenError, KeyError, TypeError, ValueError):
        return None

    from apps.accounts.models import User

    def _fetch():
        return User.objects.filter(pk=user_id, is_active=True).first()

    return await sync_to_async(_fetch)()


class AgentConsumer(AsyncWebsocketConsumer):
    """Connexion du relay. Identité = l'utilisateur propriétaire du token."""

    async def connect(self):
        user = await _authenticate(self.scope)
        if user is None:
            return await self.close(code=4401)
        self.user = user
        self.relay_id = uuid.uuid4().hex

        from apps.agent.registry import get_registry

        registry = await sync_to_async(get_registry)()
        await sync_to_async(registry.connect_relay)(
            self.relay_id, user.pk, "", self.channel_name
        )
        self._group_added = False
        self._room = f"agent-{self.relay_id}"
        await self.channel_layer.group_add(self._room, self.channel_name)
        self._group_added = True
        await self.accept()
        await self.send(text_data=json.dumps({"type": "agent.hello", "relay_id": self.relay_id}))

    async def receive(self, text_data=None, bytes_data=None):
        if not text_data:
            return
        try:
            message = json.loads(text_data)
        except json.JSONDecodeError:
            return
        mtype = message.get("type")
        if mtype == "ping":
            await self.send(text_data=json.dumps({"type": "pong", "timestamp": timezone.now().isoformat()}))
            return
        if mtype == "agent.register":
            await self._handle_register(message)
        elif mtype == "agent.status":
            await self._handle_status(message)
        elif mtype == "agent.ack":
            await self._handle_ack(message)
        # autres messages : ignorés silencieusement

    async def _handle_register(self, message):
        from apps.agent.registry import get_registry
        from apps.agent import services

        registry = await sync_to_async(get_registry)()
        label = str(message.get("relay_label") or "")
        await sync_to_async(registry.re_register)(self.relay_id, label)
        devices = message.get("devices") or []
        await sync_to_async(registry.register_devices)(self.relay_id, devices)

    async def _handle_status(self, message):
        from apps.agent.registry import get_registry
        from apps.agent import services

        registry = await sync_to_async(get_registry)()
        devices = message.get("devices") or []
        session = message.get("session") if isinstance(message.get("session"), dict) else None
        await sync_to_async(services.apply_status_message)(self.relay_id, devices, session)

    async def _handle_ack(self, message):
        from apps.agent.registry import get_registry

        session_id = str(message.get("session_id") or "")
        event = str(message.get("event") or "")
        if not session_id or not event:
            return
        registry = await sync_to_async(get_registry)()
        await sync_to_async(registry.resolve_ack)(self.relay_id, session_id, event, message)

    async def session_command(self, event):
        """Message ``session.command`` du channel-layer → commande vers le relay."""
        payload = event.get("payload") or {}
        await self.send(text_data=json.dumps(payload))

    async def disconnect(self, code):
        from apps.agent.registry import get_registry

        registry = await sync_to_async(get_registry)()
        device_ids = await sync_to_async(registry.disconnect_relay)(self.relay_id)
        for did in device_ids:
            # Transitions de présence : aucun heartbeat ne remonte, donc le
            # backend doit refléter « hors ligne » honnêtement.
            from apps.agent.services import emit_device_connection_changed

            await sync_to_async(emit_device_connection_changed)(
                did, False, None, None, None
            )
        if getattr(self, "_group_added", False) and getattr(self, "_room", None):
            try:
                await self.channel_layer.group_discard(self._room, self.channel_name)
            except Exception:  # noqa: BLE001
                logger.exception("ws.group_discard_failed", relay_id=self.relay_id)
