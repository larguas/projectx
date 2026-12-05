"""Registre en mémoire des relays (agents) et de leurs capteurs (P19).

Source unique de vérité pour la présence des capteurs côté backend. Il ne
doit surtout JAMAIS être déduit de ``Device.last_seen_at`` (qui reflète
l'ingestion réelle, pas l'état BLE) : seuls les battements ``agent.status``
du relay font foi.

Limites honnêtes : tout vit dans la mémoire du processus (daphne). Après un
redémarrage backend, tous les capteurs sont « hors ligne » jusqu'au
re-enregistrement du relay (secondes) — l'UI est honnête sur ce point.
"""

from __future__ import annotations

import threading
import uuid
from dataclasses import dataclass, field
from datetime import datetime, timedelta
from typing import Any, Optional

# Un capteur sans battement depuis ce délai est « hors ligne ». Le relay
# émet un battement toutes les 2 s (configurable) ; 10 s est assez tolérant
# pour une coupure de réseau passagère, assez court pour une reconnexion rapide.
HEARTBEAT_STALE_SECONDS = 10.0

# Statuts d'acquisition connus du relay (affichés tel quel à l'UI).
ACQUISITION_STATES = ("idle", "recording", "paused", "stopping", "flushing", "stopped")


@dataclass
class PendingAck:
    """Acquittement WS en attente de résolution par ``agent.ack``."""

    relay_id: str
    session_id: str
    event: str  # « session.started » | « session.paused » | ...
    event_obj: threading.Event = field(default_factory=threading.Event)
    payload: Optional[dict] = None

    def resolve(self, payload: Optional[dict] = None) -> None:
        self.payload = payload or {}
        self.event_obj.set()

    def wait(self, timeout: float) -> tuple[bool, Optional[dict]]:
        ok = self.event_obj.wait(timeout)
        return ok, self.payload


@dataclass
class AgentDeviceState:
    """État d'un capteur connu d'un relay."""

    device_id: str
    relay_id: str
    identifier: str = ""
    connected: bool = False
    battery_level: Optional[int] = None
    quality: Optional[dict] = None  # {frames, samples, rate_hz}
    acquisition_state: Optional[str] = None  # "idle" | "recording" | "paused" | ...
    session_id: Optional[str] = None
    last_status_at: Optional[datetime] = None

    def is_fresh(self, now: datetime) -> bool:
        if self.last_status_at is None:
            return False
        return (now - self.last_status_at) <= timedelta(seconds=HEARTBEAT_STALE_SECONDS)

    def is_connected(self, now: datetime) -> bool:
        return self.connected and self.is_fresh(now)


@dataclass
class AgentRelayState:
    """État d'un relay (une connexion WS)."""

    relay_id: str
    user_id: int
    label: str = ""
    channel_name: str = ""
    connected: bool = True
    last_heartbeat_at: Optional[datetime] = None

    def is_fresh(self, now: datetime) -> bool:
        if self.last_heartbeat_at is None:
            return True  # connecté, pas encore de battement : fraîche
        return (now - self.last_heartbeat_at) <= timedelta(seconds=HEARTBEAT_STALE_SECONDS)


class AgentRegistry:
    """Registre thread-safe (le consumer WS et les services REST le partagent)."""

    def __init__(self) -> None:
        self._lock = threading.Lock()
        self.relays: dict[str, AgentRelayState] = {}
        self.devices: dict[str, AgentDeviceState] = {}
        self._pending_acks: dict[tuple, PendingAck] = {}

    # -- relays -------------------------------------------------------------

    def connect_relay(
        self,
        relay_id: str,
        user_id: int,
        label: str,
        channel_name: str,
    ) -> AgentRelayState:
        with self._lock:
            state = AgentRelayState(
                relay_id=relay_id,
                user_id=user_id,
                label=label,
                channel_name=channel_name,
                connected=True,
                last_heartbeat_at=None,
            )
            self.relays[relay_id] = state
            return state

    def disconnect_relay(self, relay_id: str) -> list[str]:
        """Dé-connecte un relay ; retourne les identifiants de capteurs concernés."""
        with self._lock:
            state = self.relays.pop(relay_id, None)
            if state is None:
                return []
            device_ids = [d.device_id for d in self.devices.values() if d.relay_id == relay_id]
            for did in device_ids:
                st = self.devices.get(did)
                if st is not None:
                    st.connected = False
                    st.acquisition_state = None
                    st.session_id = None
                    st.last_status_at = None
            for key, pending in list(self._pending_acks.items()):
                if pending.relay_id == relay_id:
                    pending.resolve({"error": "relay_disconnected"})
                    del self._pending_acks[key]
            return device_ids

    def re_register(self, relay_id: str, label: str) -> None:
        with self._lock:
            state = self.relays.get(relay_id)
            if state is not None:
                state.label = label
                state.connected = True
                state.last_heartbeat_at = None

    # -- capteurs -----------------------------------------------------------

    def register_devices(
        self, relay_id: str, devices: list[dict]
    ) -> list[AgentDeviceState]:
        """Enrôle les capteurs connus du relay.

        Chaque entrée attend ``device_id`` (UUID backend) ; ``identifier``
        (identifiant BLE/local) est optionnel.
        """
        out: list[AgentDeviceState] = []
        with self._lock:
            for entry in devices or []:
                device_id = str(entry.get("device_id") or "").strip()
                if not device_id:
                    continue
                existing = self.devices.get(device_id)
                if existing is not None and existing.relay_id != relay_id:
                    # Capteur encore actif sous un AUTRE relay : refus honnête —
                    # le capteur appartient à ce relay. Un capteur éteint/stale
                    # (relay déconnecté ou battement ancien) est libre de revenir.
                    if existing.is_connected(datetime.now()):
                        continue
                st = self.devices.get(device_id)
                if st is None:
                    st = AgentDeviceState(device_id=device_id, relay_id=relay_id)
                    self.devices[device_id] = st
                st.relay_id = relay_id
                st.identifier = str(entry.get("identifier") or st.identifier)
                out.append(st)
            return out

    def update_status(self, relay_id: str, messages: list[dict], session: Optional[dict]):
        """Applique un battement ``agent.status``.

        Retourne une liste de ``(state, before)`` où ``before`` capture les
        valeurs clés (``connected``, ``acquisition_state``) AVANT la mise à jour,
        pour que le service détecte les transitions.
        """
        now = datetime.now()
        touched = []
        with self._lock:
            relay = self.relays.get(relay_id)
            if relay is not None:
                relay.last_heartbeat_at = now
            for entry in messages or []:
                device_id = str(entry.get("device_id") or "").strip()
                if not device_id:
                    continue
                st = self.devices.get(device_id)
                before = {"connected": st.connected if st else False}
                if st is None:
                    st = AgentDeviceState(device_id=device_id, relay_id=relay_id)
                    self.devices[device_id] = st
                st.connected = bool(entry.get("connected", False))
                st.battery_level = entry.get("battery_level")
                quality = entry.get("quality")
                st.quality = quality if isinstance(quality, dict) else None
                st.acquisition_state = entry.get("acquisition_state")
                st.session_id = entry.get("session_id") or (session or {}).get("session_id")
                st.last_status_at = now
                touched.append((st, before))
            return touched

    def touch_relay(self, relay_id: str) -> None:
        with self._lock:
            relay = self.relays.get(relay_id)
            if relay is not None:
                relay.last_heartbeat_at = datetime.now()

    # -- acks ----------------------------------------------------------------

    def register_pending_ack(self, relay_id: str, session_id: str, event: str) -> PendingAck:
        with self._lock:
            key = (relay_id, session_id, event)
            pending = PendingAck(relay_id=relay_id, session_id=session_id, event=event)
            self._pending_acks[key] = pending
            return pending

    def pop_pending_ack(self, relay_id: str, session_id: str, event: str) -> None:
        with self._lock:
            self._pending_acks.pop((relay_id, session_id, event), None)

    def resolve_ack(self, relay_id: str, session_id: str, event: str, payload: Optional[dict]) -> None:
        with self._lock:
            pending = self._pending_acks.pop((relay_id, session_id, event), None)
            if pending is not None:
                pending.resolve(payload)

    def pending_ack(self, relay_id: str, session_id: str, event: str) -> Optional[PendingAck]:
        with self._lock:
            return self._pending_acks.get((relay_id, session_id, event))

    # -- requêtes ------------------------------------------------------------

    def get_relay(self, relay_id: str) -> Optional[AgentRelayState]:
        with self._lock:
            relay = self.relays.get(relay_id)
            if relay is not None and not relay.is_fresh(datetime.now()):
                relay.connected = False
            return relay

    def get_device(self, device_id: str) -> Optional[AgentDeviceState]:
        with self._lock:
            st = self.devices.get(device_id)
            if st is not None and not st.is_fresh(datetime.now()):
                st.connected = False
            return st

    def get_device_connected(self, device_id: str, now: datetime) -> bool:
        with self._lock:
            st = self.devices.get(device_id)
            return bool(st and st.is_connected(now))

    def all_devices(self) -> dict[str, AgentDeviceState]:
        with self._lock:
            return dict(self.devices)

    def device_for_session(self, session) -> Optional[str]:
        """Premier capteur lié à la séance (primary d'abord)."""
        role_order = {"primary": 0, "secondary": 1}
        ordered = sorted(
            session.devices.all(), key=lambda sd: role_order.get(sd.role, 9)
        )
        return str(ordered[0].device_id) if ordered else None

    @staticmethod
    def new_id() -> str:
        return uuid.uuid4().hex


# Registre singleton du processus (daphne — état partagé WS + REST).
_registry = AgentRegistry()


def get_registry() -> AgentRegistry:
    return _registry
