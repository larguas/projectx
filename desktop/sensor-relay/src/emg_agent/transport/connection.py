"""P07 — Connection Manager : état de la connexion au backend.

- état en ligne / hors ligne déduit des résultats de requêtes + sonde légère
  (``GET /api/v1/health/``) ;
- backoff exponentiel avec gigue entre les sondes hors ligne ;
- respect de ``Retry-After`` (429) ;
- pause en ``reauth_required`` (plus aucune requête tant que l'authentification
  n'est pas rétablie) ;
- reprise automatique dès qu'une requête réussit ;
- estimation du décalage d'horloge via ``server_time`` (médiane des derniers
  échantillons, avertissement au-delà d'un seuil).
"""

from __future__ import annotations

import asyncio
import datetime as dt
import random
import statistics
import time
from collections.abc import Callable
from dataclasses import dataclass
from enum import StrEnum

import structlog

from emg_agent.transport.client import (
    AuthRequired,
    BackendClient,
    BackendError,
    RateLimited,
)


class ConnectionState(StrEnum):
    """État de la connexion telle que vue par le module."""

    ONLINE = "online"
    OFFLINE = "offline"
    REAUTH_REQUIRED = "reauth_required"


@dataclass(frozen=True, slots=True)
class BackoffPolicy:
    """Backoff exponentiel avec gigue (bornes en secondes)."""

    base: float = 1.0
    cap: float = 300.0

    def delay(self, failures: int) -> float:
        """Délai brut (sans gigue) après ``failures`` échecs consécutifs."""
        return min(self.cap, self.base * (2.0 ** max(0, failures)))


def _jittered(delay: float) -> float:
    """Gigue : moitié à pleine valeur du délai brut (évite les rafales)."""
    return delay * random.uniform(0.5, 1.0)


class ConnectionManager:
    """Suit l'état de la connexion et sonde le backend quand il est perdu.

    ``on_state_change`` est appelé à chaque transition d'état ; ``on_warn``
    pour les avertissements (décalage d'horloge).
    """

    def __init__(
        self,
        client: BackendClient,
        *,
        probe_interval: float = 10.0,
        reauth_poll: float = 30.0,
        backoff: BackoffPolicy | None = None,
        skew_threshold_ms: float = 5_000.0,
        on_state_change: Callable[[ConnectionState], None] | None = None,
        on_warn: Callable[[str], None] | None = None,
    ) -> None:
        self._client = client
        self._probe_interval = probe_interval
        self._reauth_poll = reauth_poll
        self._backoff = backoff or BackoffPolicy()
        self._skew_threshold_ms = skew_threshold_ms
        self._on_state_change = on_state_change or (lambda _state: None)
        self._on_warn = on_warn or (lambda _message: None)
        self._state = ConnectionState.OFFLINE
        self._consecutive_failures = 0
        self._retry_after_until: float | None = None
        self._skew_samples: list[float] = []
        self._skew_warned = False

    # -- état ----------------------------------------------------------------

    @property
    def state(self) -> ConnectionState:
        return self._state

    @property
    def clock_skew_ms(self) -> float | None:
        """Décalage estimé ``serveur - client`` (médiane), en ms."""
        if not self._skew_samples:
            return None
        return statistics.median(self._skew_samples)

    def _set_state(self, new: ConnectionState) -> None:
        if new is self._state:
            return
        old = self._state
        self._state = new
        structlog.get_logger().info("connection.etat", ancien=old.value, nouveau=new.value)
        self._on_state_change(new)

    # -- signalement des résultats --------------------------------------------

    def record_success(self, server_time: dt.datetime | None = None) -> None:
        """Une requête a réussi : la connexion est (re)tablie."""
        self._consecutive_failures = 0
        self._retry_after_until = None
        if server_time is not None:
            now = dt.datetime.now(dt.UTC)
            offset_ms = (server_time - now).total_seconds() * 1000.0
            self._skew_samples.append(offset_ms)
            del self._skew_samples[:-32]
            skew = statistics.median(self._skew_samples)
            if abs(skew) > self._skew_threshold_ms and not self._skew_warned:
                message = (
                    f"Décalage d'horloge estimé : {skew:+.0f} ms "
                    f"(seuil {self._skew_threshold_ms:.0f} ms)."
                )
                structlog.get_logger().warning("connection.decalage_horloge", skew_ms=skew)
                self._on_warn(message)
                self._skew_warned = True
            elif abs(skew) <= self._skew_threshold_ms:
                self._skew_warned = False
        self._set_state(ConnectionState.ONLINE)

    def record_failure(self, exc: BackendError) -> None:
        """Une requête a échoué : classification et passage hors ligne si besoin."""
        if isinstance(exc, AuthRequired):
            # Pause totale : aucune requête tant que l'authentification n'est
            # pas rétablie (reprise par record_success / reset_reauth).
            self._set_state(ConnectionState.REAUTH_REQUIRED)
            return
        self._consecutive_failures += 1
        if isinstance(exc, RateLimited) and exc.retry_after is not None:
            self._retry_after_until = time.monotonic() + exc.retry_after
        self._set_state(ConnectionState.OFFLINE)

    def reset_reauth(self) -> None:
        """Rétabli manuellement après ré-authentification (P06)."""
        if self._state is ConnectionState.REAUTH_REQUIRED:
            self._set_state(ConnectionState.OFFLINE)

    # -- sonde -----------------------------------------------------------------

    def next_probe_delay(self, now: float | None = None) -> float:
        """Délai avant la prochaine sonde (Retry-After prioritaire, sinon backoff)."""
        now = time.monotonic() if now is None else now
        if self._retry_after_until is not None:
            remaining = self._retry_after_until - now
            if remaining > 0:
                return remaining
            self._retry_after_until = None  # expiré → retour au backoff
        return _jittered(self._backoff.delay(self._consecutive_failures))

    async def probe_loop(self, stop: asyncio.Event) -> None:
        """Sonde ``/health/`` : hors ligne (backoff), en reauth (pause), en ligne (routinier)."""
        logger = structlog.get_logger()
        while not stop.is_set():
            if self._state is ConnectionState.REAUTH_REQUIRED:
                await self._wait(stop, self._reauth_poll)
                continue
            if self._state is ConnectionState.OFFLINE:
                delay = self.next_probe_delay()
                if delay > 0 and await self._wait(stop, delay):
                    break
            try:
                await self._client.health()
            except BackendError as exc:
                self.record_failure(exc)
                continue
            self.record_success(None)
            logger.info("connection.sonde_ok")
            await self._wait(stop, self._probe_interval)

    async def _wait(self, stop: asyncio.Event, timeout: float) -> bool:
        """Attends ``timeout`` secondes ; renvoie ``True`` si ``stop`` est levé."""
        try:
            await asyncio.wait_for(stop.wait(), timeout=timeout)
            return True
        except TimeoutError:
            return False
