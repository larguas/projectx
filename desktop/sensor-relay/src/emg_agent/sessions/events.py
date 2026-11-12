"""Bus d'événements de séance (P08).

Événements typés consommés par l'API locale (P09) et la UI (P12) :
changements d'état, qualité, capteurs, progression d'envoi, alertes.

Le bus est synchrone côté publication (``put_nowait`` sur des files sans
borne) : un consommateur lent ne doit jamais bloquer l'orchestration.
"""

from __future__ import annotations

import asyncio
import datetime as dt
from collections import deque
from collections.abc import Callable
from dataclasses import dataclass, field
from enum import StrEnum
from typing import Any


class SessionEventKind(StrEnum):
    """Familles d'événements émis par l'orchestration de séance."""

    STATE_CHANGED = "state_changed"
    QUALITY = "quality"
    SENSOR_CONNECTED = "sensor_connected"
    SENSOR_DISCONNECTED = "sensor_disconnected"
    UPLOAD_PROGRESS = "upload_progress"
    ALERT = "alert"
    MARKER_ADDED = "marker_added"
    DECISION_REQUIRED = "decision_required"


@dataclass(slots=True)
class SessionEvent:
    """Un événement de séance horodaté (UTC)."""

    kind: SessionEventKind
    session_id: str | None
    at: dt.datetime
    payload: dict[str, Any] = field(default_factory=dict)


class EventBus:
    """Publie des ``SessionEvent`` vers des abonnés asyncio.

    :param now: horloge injectable (tests) ; défaut « maintenant » UTC.
    :param history_maxlen: taille bornée de l'historique consultable.
    """

    def __init__(
        self,
        *,
        now: Callable[[], dt.datetime] | None = None,
        history_maxlen: int = 1024,
    ) -> None:
        self._now = now or (lambda: dt.datetime.now(dt.UTC))
        self._subscribers: set[asyncio.Queue[SessionEvent]] = set()
        self.history: deque[SessionEvent] = deque(maxlen=history_maxlen)

    def subscribe(self) -> asyncio.Queue[SessionEvent]:
        """Ouvre une file d'écoute ; à transmettre à un abonné unique."""
        queue: asyncio.Queue[SessionEvent] = asyncio.Queue()
        self._subscribers.add(queue)
        return queue

    def unsubscribe(self, queue: asyncio.Queue[SessionEvent]) -> None:
        self._subscribers.discard(queue)

    @property
    def subscriber_count(self) -> int:
        return len(self._subscribers)

    def publish(
        self, kind: SessionEventKind | str, *, session_id: str | None = None, **payload: Any
    ) -> SessionEvent:
        """Émet un événement (non bloquant) et le conserve dans l'historique."""
        event = SessionEvent(
            kind=SessionEventKind(kind), session_id=session_id, at=self._now(), payload=payload
        )
        self.history.append(event)
        for queue in list(self._subscribers):
            queue.put_nowait(event)
        return event
