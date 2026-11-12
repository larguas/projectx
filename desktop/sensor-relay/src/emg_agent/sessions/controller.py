"""Machine à états de séance, persistée (P08).

Diagramme (doc P08) :

    idle → preparing → ready → recording → stopping → flushing → completing → done
                              ↓                                   ↑
                        needs_attention ───────────────────────────┘
    failed / cancelled depuis n'importe quel état actif

L'état est persisté dans ``local_sessions`` (outbox P05) à chaque
transition : un crash ne peut pas faire perdre la position de la séance.
"""

from __future__ import annotations

import datetime as dt
import json
import uuid
from collections.abc import Callable
from enum import StrEnum
from typing import Any

from emg_agent.sessions.events import EventBus, SessionEventKind
from emg_agent.storage.outbox import OutboxStore


class SessionState(StrEnum):
    """États du cycle de vie local d'une séance."""

    IDLE = "idle"
    PREPARING = "preparing"
    READY = "ready"
    RECORDING = "recording"
    STOPPING = "stopping"
    FLUSHING = "flushing"
    COMPLETING = "completing"
    DONE = "done"
    NEEDS_ATTENTION = "needs_attention"
    FAILED = "failed"
    CANCELLED = "cancelled"


#: États où la séance est en cours (failed/cancelled y sont autorisés).
ACTIVE_STATES: frozenset[SessionState] = frozenset(
    {
        SessionState.PREPARING,
        SessionState.READY,
        SessionState.RECORDING,
        SessionState.STOPPING,
        SessionState.FLUSHING,
        SessionState.COMPLETING,
        SessionState.NEEDS_ATTENTION,
    }
)

TERMINAL_STATES: frozenset[SessionState] = frozenset(
    {SessionState.DONE, SessionState.FAILED, SessionState.CANCELLED}
)

#: États dont on propose la reprise après un redémarrage (doc P08 « Reprise »).
RECOVERABLE_STATES: tuple[SessionState, ...] = (
    SessionState.RECORDING,
    SessionState.FLUSHING,
    SessionState.COMPLETING,
)

_TRANSITIONS: dict[SessionState, frozenset[SessionState]] = {
    SessionState.IDLE: frozenset({SessionState.PREPARING}),
    SessionState.PREPARING: frozenset(
        {SessionState.READY, SessionState.IDLE, SessionState.FAILED, SessionState.CANCELLED}
    ),
    SessionState.READY: frozenset(
        {
            SessionState.RECORDING,
            SessionState.NEEDS_ATTENTION,
            SessionState.IDLE,
            SessionState.FAILED,
            SessionState.CANCELLED,
        }
    ),
    SessionState.RECORDING: frozenset(
        {
            SessionState.STOPPING,
            SessionState.NEEDS_ATTENTION,
            SessionState.FAILED,
            SessionState.CANCELLED,
        }
    ),
    SessionState.STOPPING: frozenset(
        {
            SessionState.FLUSHING,
            SessionState.NEEDS_ATTENTION,
            SessionState.FAILED,
            SessionState.CANCELLED,
        }
    ),
    SessionState.FLUSHING: frozenset(
        {
            SessionState.COMPLETING,
            SessionState.NEEDS_ATTENTION,
            SessionState.FAILED,
            SessionState.CANCELLED,
        }
    ),
    SessionState.COMPLETING: frozenset(
        {
            SessionState.DONE,
            SessionState.NEEDS_ATTENTION,
            SessionState.FAILED,
            SessionState.CANCELLED,
        }
    ),
    SessionState.NEEDS_ATTENTION: frozenset(
        {
            SessionState.READY,
            SessionState.RECORDING,
            SessionState.STOPPING,
            SessionState.COMPLETING,
            SessionState.DONE,
            SessionState.FAILED,
            SessionState.CANCELLED,
        }
    ),
    SessionState.DONE: frozenset(),
    SessionState.FAILED: frozenset(),
    SessionState.CANCELLED: frozenset(),
}


class InvalidTransitionError(RuntimeError):
    """Transition d'état interdite par la machine à états."""

    def __init__(self, current: SessionState, target: SessionState) -> None:
        super().__init__(f"Transition interdite : {current.value} → {target.value}")
        self.current = current
        self.target = target


def can_transition(current: SessionState, target: SessionState) -> bool:
    return target in _TRANSITIONS[current]


class SessionController:
    """Porte l'état d'une séance et le persiste à chaque transition.

    :param outbox: store SQLite (table ``local_sessions`` + ``kv``).
    :param bus: bus d'événements alimenté à chaque transition.
    :param local_id: identifiant local ; généré si absent (reprise).
    :param now: horloge injectable (tests).
    """

    def __init__(
        self,
        outbox: OutboxStore,
        bus: EventBus,
        *,
        local_id: str | None = None,
        now: Callable[[], dt.datetime] | None = None,
    ) -> None:
        self._outbox = outbox
        self._bus = bus
        self._now = now or (lambda: dt.datetime.now(dt.UTC))
        self.local_id = local_id or uuid.uuid4().hex[:12]
        self._state: SessionState | None = None
        self._context: dict[str, Any] = {}

    # -- état -----------------------------------------------------------------

    @property
    def state(self) -> SessionState:
        if self._state is None:
            raise RuntimeError("Séance non initialisée (attendu create() ou restore())")
        return self._state

    @property
    def context(self) -> dict[str, Any]:
        return dict(self._context)

    def can_transition(self, target: SessionState | str) -> bool:
        return can_transition(self.state, SessionState(target))

    async def transition(self, target: SessionState | str, **reason: Any) -> SessionState:
        """Valide, persiste et publie une transition ; lève sinon."""
        new = SessionState(target)
        if not can_transition(self.state, new):
            raise InvalidTransitionError(self.state, new)
        old = self.state
        self._state = new
        await self._outbox.upsert_local_session(self.local_id, state=new.value)
        self._bus.publish(
            SessionEventKind.STATE_CHANGED,
            session_id=self.local_id,
            old=old.value,
            new=new.value,
            at=self._now().isoformat(),
            **reason,
        )
        return new

    # -- contexte persisté ------------------------------------------------------

    async def set_context(self, **fields: Any) -> None:
        """Met à jour le contexte JSON de la séance (persisté immédiatement)."""
        self._context.update(fields)
        await self._outbox.set_kv(
            f"session:{self.local_id}:context", json.dumps(self._context, sort_keys=True)
        )

    # -- cycle de vie ------------------------------------------------------------

    async def create(self, *, athlete_id: str | None = None) -> SessionState:
        """Crée une séance locale ``idle`` (persistée)."""
        if self._state is not None:
            raise RuntimeError("Séance déjà initialisée")
        self._state = SessionState.IDLE
        await self._outbox.upsert_local_session(self.local_id, athlete_id=athlete_id)
        self._bus.publish(
            SessionEventKind.STATE_CHANGED,
            session_id=self.local_id,
            old=None,
            new=self._state.value,
            at=self._now().isoformat(),
        )
        return self._state

    async def restore(self) -> SessionState:
        """Recharge l'état persisté (après redémarrage)."""
        row = await self._outbox.get_local_session(self.local_id)
        if row is None or row["state"] is None:
            raise RuntimeError(f"Séance locale inconnue : {self.local_id}")
        self._state = SessionState(row["state"])
        raw = await self._outbox.get_kv(f"session:{self.local_id}:context")
        if raw is not None:
            self._context = json.loads(raw)
        return self._state

    @staticmethod
    async def recoverable(outbox: OutboxStore) -> list[dict[str, Any]]:
        """Séances locales à reprendre après un redémarrage (doc P08)."""
        rows = await outbox.list_local_sessions([state.value for state in RECOVERABLE_STATES])
        return rows
