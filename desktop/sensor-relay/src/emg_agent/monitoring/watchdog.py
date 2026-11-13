"""P13 — chien de garde : vérifications périodiques de santé.

Quatre règles (seuils dans :class:`WatchdogConfig`) :

- ``no_frames``       : capteur connecté mais plus aucune trame depuis X s ;
- ``uploader_blocked`` : des blocs sont en attente/involés sans aucun accusé
                         depuis X s ;
- ``disk_low``        : espace disque sous le seuil (identique au preflight) ;
- ``clock_skew``      : décalage d'horloge avec le serveur trop important.

Chaque alerte n'est émise qu'à l'entrée en défaut (pas de spam par tick).

**Veille/réveil** : l'horloge monotone ne s'avance pas pendant la veille du
Mac (mach_absolute_time) ni pendant un suspend Linux — on compare donc
l'écart d'heure murale à l'écart monotone entre deux ticks ; si la machine a
été endormie, le trou est consigné et le callback ``on_resume`` est appelé
(reconnexion capteur / re-vérification réseau gérées par les boucles
existantes : ``_watch_sensor`` de la séance et probe loop du backend).

Tout est testable sans OS réel : horloges injectables, snapshot injectable.
"""

from __future__ import annotations

import asyncio
import contextlib
import time
from collections.abc import Awaitable, Callable
from dataclasses import dataclass


@dataclass(frozen=True)
class WatchdogConfig:
    """Seuils du chien de garde (valeurs par défaut, ajustables en tests)."""

    #: Plus de trame pendant X s alors que le capteur est connecté.
    no_frame_timeout_s: float = 10.0
    #: Des blocs en attente sans aucun accusé depuis X s.
    uploader_stall_timeout_s: float = 60.0
    #: Espace disque minimal (Mo) — même seuil que le preflight de séance.
    disk_free_min_mb: int = 2048
    #: |décalage d'horloge| maximal toléré (ms).
    clock_skew_max_ms: float = 5_000.0
    #: Période d'un tick (s).
    tick_interval_s: float = 5.0
    #: Écart de veille détecté si (heure murale - monotone) > X s entre deux ticks.
    resume_gap_s: float = 30.0


@dataclass(frozen=True)
class HealthSnapshot:
    """Instantané de santé à un instant ``t`` (horloge monotone)."""

    #: Un capteur est actuellement connecté.
    sensor_connected: bool
    #: Trames reçues par la pipeline active (``None`` : pas de séance en cours).
    frames_received: int | None
    #: Blocs outbox en attente d'envoi.
    pending_blocks: int
    #: Blocs outbox en cours d'envoi (inflight).
    inflight_blocks: int
    #: Total des accusés reçus (compteur métriques, croissant).
    blocks_acked: int
    #: Espace disque libre (Mo) sur le volume des données.
    disk_free_mb: float
    #: Décalage d'horloge mesuré (ms), ``None`` si inconnu.
    clock_skew_ms: float | None


@dataclass(frozen=True)
class WatchdogAlert:
    """Alerte produite par une règle."""

    code: str
    message: str


class RuleEvaluator:
    """Évalue les règles sur des snapshots successifs (pur, synchrone).

    L'horloge est injectée par l'appelant via le paramètre ``now`` de
    :meth:`check` ; l'évaluateur mémorise le dernier changement des
    compteurs pour détecter les stases (« plus rien ne bouge depuis X s »).
    """

    def __init__(self, config: WatchdogConfig) -> None:
        self._config = config
        self._last_frames: int | None = None
        self._frames_change_at: float | None = None
        self._last_acked: int | None = None
        self._acked_change_at: float | None = None

    def check(self, snapshot: HealthSnapshot, now: float) -> list[WatchdogAlert]:
        """Évalue toutes les règles à l'instant ``now`` (monotone)."""
        self._track_frames(snapshot.frames_received, now)
        self._track_acks(snapshot.blocks_acked, now)

        alerts: list[WatchdogAlert] = []
        cfg = self._config

        if snapshot.sensor_connected and self._frames_change_at is not None:
            idle_s = now - self._frames_change_at
            if idle_s > cfg.no_frame_timeout_s:
                alerts.append(
                    WatchdogAlert(
                        "no_frames",
                        f"Capteur connecté mais plus de trame depuis {idle_s:.0f} s.",
                    )
                )

        queued = snapshot.pending_blocks + snapshot.inflight_blocks
        if queued > 0 and self._acked_change_at is not None:
            stall_s = now - self._acked_change_at
            if stall_s > cfg.uploader_stall_timeout_s:
                alerts.append(
                    WatchdogAlert(
                        "uploader_blocked",
                        f"{queued} bloc(s) en attente sans accusé depuis {stall_s:.0f} s.",
                    )
                )

        if snapshot.disk_free_mb < cfg.disk_free_min_mb:
            alerts.append(
                WatchdogAlert(
                    "disk_low",
                    f"Disque presque plein : {snapshot.disk_free_mb:.0f} Mo libres "
                    f"(seuil {cfg.disk_free_min_mb} Mo).",
                )
            )

        skew = snapshot.clock_skew_ms
        if skew is not None and abs(skew) > cfg.clock_skew_max_ms:
            alerts.append(
                WatchdogAlert(
                    "clock_skew",
                    f"Horloge très décalée du serveur : {skew:+.0f} ms.",
                )
            )

        return alerts

    def _track_frames(self, frames: int | None, now: float) -> None:
        if frames is None:
            self._last_frames = None
            self._frames_change_at = None
            return
        if self._last_frames is None or frames != self._last_frames:
            self._frames_change_at = now
        self._last_frames = frames

    def _track_acks(self, acked: int, now: float) -> None:
        if self._last_acked is None or acked != self._last_acked:
            self._acked_change_at = now
        self._last_acked = acked


class Watchdog:
    """Boucle d'alertes du daemon (une tâche asyncio, lancée par le core)."""

    def __init__(
        self,
        config: WatchdogConfig,
        *,
        snapshot_provider: Callable[[], Awaitable[HealthSnapshot]],
        on_alert: Callable[[str, str], None],
        on_resume: Callable[[float], Awaitable[None]] | None = None,
        now: Callable[[], float] = time.monotonic,
        wall: Callable[[], float] = time.time,
    ) -> None:
        self._config = config
        self._snapshot_provider = snapshot_provider
        self._on_alert = on_alert
        self._on_resume = on_resume
        self._now = now
        self._wall = wall
        self._evaluator = RuleEvaluator(config)
        self._active: set[str] = set()
        self._last_mono: float | None = None
        self._last_wall: float | None = None

    @property
    def active_alerts(self) -> frozenset[str]:
        """Codes d'alertes actuellement actifs (tests/UI)."""
        return frozenset(self._active)

    async def tick(self) -> list[WatchdogAlert]:
        """Un passage de vérification ; renvoie les alertes nouvellement émises."""
        mono, wall = self._now(), self._wall()
        alerts = self._evaluator.check(await self._snapshot_provider(), mono)
        fired: list[WatchdogAlert] = []
        for alert in alerts:
            if alert.code not in self._active:
                self._active.add(alert.code)
                fired.append(alert)
                self._on_alert(alert.code, alert.message)
        # Retour à la normale : l'alerte n'est plus active (pas d'événement).
        self._active.intersection_update(a.code for a in alerts)

        if self._last_wall is not None and self._last_mono is not None:
            sleep_s = (wall - self._last_wall) - (mono - self._last_mono)
            if sleep_s > self._config.resume_gap_s and self._on_resume is not None:
                await self._on_resume(wall - self._last_wall)
        self._last_mono, self._last_wall = mono, wall
        return fired

    async def run(self, stop: asyncio.Event) -> None:
        """Boucle principale jusqu'à ``stop`` (annulable)."""
        while not stop.is_set():
            # Le chien de garde ne doit jamais tuer le daemon.
            with contextlib.suppress(Exception):
                await self.tick()
            try:
                await asyncio.wait_for(stop.wait(), timeout=self._config.tick_interval_s)
            except TimeoutError:
                continue
