"""P08 — Orchestration de l'enregistrement et de la fin de séance.

Relie les briques existantes autour du contrôleur d'état (``controller.py``) :

- ``start`` : création de la séance backend (+ ``PUT channels/devices``),
  ``start``, puis démarrage du pipeline P04 vers l'outbox ; veille OS bloquée ;
- ``stop`` : fermeture propre du flux, vidage du buffer, attente de l'accusé
  de tous les blocs (progression publiée), vérification ``GET /ingestion/``,
  ``complete``, purge (P07) ;
- réseau manquant à la fin : état ``completing`` persisté, reprise via
  ``resume_completion`` ; au délai maximal : décision demandée (4 options).

Le module ne connaît ni le modèle de capteur, ni le transport BLE : le flux
de trames est injecté, le backend passe par le ``BackendClient`` typé.
"""

from __future__ import annotations

import asyncio
from collections.abc import AsyncIterator, Callable
from dataclasses import dataclass, field
from typing import Any

from emg_agent.adapters.types import AdapterEvent, AdapterEventKind, SampleFrame
from emg_agent.logging import get_logger
from emg_agent.pipeline import RecordingPipeline
from emg_agent.platform.base import PlatformServices
from emg_agent.sessions.calibration import CalibrationPlan, CalibrationRunner
from emg_agent.sessions.controller import SessionController, SessionState
from emg_agent.sessions.events import EventBus, SessionEventKind
from emg_agent.sessions.preparation import PreparationError
from emg_agent.storage.outbox import OutboxStore
from emg_agent.transport.client import BackendClient, BackendError, Conflict
from emg_agent.transport.uploader import Uploader

#: Options proposées au délai maximal (doc P08 « Arrêt »).
DECISION_OPTIONS: tuple[str, ...] = (
    "attendre",
    "terminer_arriere_plan",
    "forcer_fin_perte_declaree",
    "annuler",
)

#: Options proposées en ``needs_attention`` capteur (doc P08).
SENSOR_DECISION_OPTIONS: tuple[str, ...] = ("attendre", "arreter_terminer", "annuler")

#: Types de marqueurs acceptés (doc P08).
MARKER_KINDS: tuple[str, ...] = (
    "set_start",
    "set_end",
    "rep_start",
    "rep_end",
    "note",
    "artifact",
    "sync_pulse",
)


class FrameGate:
    """Porte sur un flux de trames : ferme proprement la source en fin de séance.

    La source est pompée dans une file ; ``close()`` annule la pompe et laisse
    la file se vider (sentinel ``None``), ce qui déclenche le vidage final du
    buffer par le pipeline — sans attendre la trame suivante.
    """

    def __init__(self, source: AsyncIterator[SampleFrame]) -> None:
        self._source = source
        self._queue: asyncio.Queue[SampleFrame | BaseException | None] = asyncio.Queue()
        self._task: asyncio.Task[None] | None = None
        self._closed = False

    def start(self) -> None:
        if self._task is None:
            self._task = asyncio.create_task(self._pump())

    async def _pump(self) -> None:
        try:
            async for frame in self._source:
                await self._queue.put(frame)
        except asyncio.CancelledError:
            raise
        except BaseException as exc:  # erreur source : transmise au collecteur
            self._queue.put_nowait(exc)
        finally:
            self._queue.put_nowait(None)

    def close(self) -> None:
        """Ferme la porte (idempotent) : plus aucune trame ne sera livrée."""
        if self._closed:
            return
        self._closed = True
        if self._task is not None and not self._task.done():
            self._task.cancel()

    def __aiter__(self) -> FrameGate:
        return self

    async def __anext__(self) -> SampleFrame:
        item = await self._queue.get()
        if item is None:
            raise StopAsyncIteration
        if isinstance(item, BaseException):
            raise item
        return item


#: Fabrique de pipeline : reçoit l'identifiant de la séance backend.
PipelineFactory = Callable[[str], RecordingPipeline]


@dataclass(frozen=True)
class StartOptions:
    """Paramètres de création de séance (contrat backend feature 06)."""

    athlete_id: str
    session_type: str  # "training" | "calibration" | "test"
    setup_id: str | None = None
    calibration_type: str | None = None
    channels: list[dict[str, Any]] | None = None  # placement manuel (XOR setup)
    device_ids: tuple[str, ...] = ()


@dataclass(frozen=True)
class StopOutcome:
    """Résultat d'un arrêt / d'une reprise de complétion."""

    state: SessionState
    completed: bool  # ``complete`` appelé + purge effectuée
    offline: bool  # réseau manquant : complétion reportée (état persisté)
    deadline_reached: bool = False  # délai maximal atteint sans accusé complet
    unsent_blocks: int = field(default=0)


class SessionOrchestrator:
    """Porte le cycle de vie d'une séance active (une instance par séance)."""

    def __init__(
        self,
        *,
        client: BackendClient,
        outbox: OutboxStore,
        uploader: Uploader,
        bus: EventBus,
        platform: PlatformServices | None = None,
        flush_deadline_s: float = 300.0,
        flush_stall_s: float = 5.0,
        reconnect_grace_s: float = 15.0,
    ) -> None:
        self._client = client
        self._outbox = outbox
        self._uploader = uploader
        self._bus = bus
        self._platform = platform
        self._flush_deadline_s = flush_deadline_s
        self._flush_stall_s = flush_stall_s
        self._reconnect_grace_s = reconnect_grace_s
        self._controller: SessionController | None = None
        self._pipeline: RecordingPipeline | None = None
        self._gate: FrameGate | None = None
        self._sleep_prevented = False
        self._watchdog_task: asyncio.Task[None] | None = None
        self._disconnected_at: float | None = None

    @classmethod
    async def recoverable(
        cls,
        *,
        client: BackendClient,
        outbox: OutboxStore,
        uploader: Uploader,
        bus: EventBus,
        platform: PlatformServices | None = None,
        flush_deadline_s: float = 300.0,
    ) -> list[SessionOrchestrator]:
        """Séances ``recording``/``flushing``/``completing`` après un crash (doc P08).

        Le flux capteur interrompu ne reprend pas la même séance : on propose
        de reprendre la synchronisation puis de terminer (``resume_completion``).
        """
        rows = await SessionController.recoverable(outbox)
        result: list[SessionOrchestrator] = []
        for row in rows:
            orch = cls(
                client=client,
                outbox=outbox,
                uploader=uploader,
                bus=bus,
                platform=platform,
                flush_deadline_s=flush_deadline_s,
            )
            controller = SessionController(outbox, bus, local_id=row["local_id"])
            await controller.restore()
            orch._controller = controller
            result.append(orch)
        return result

    # -- accès à l'état -------------------------------------------------------

    @property
    def controller(self) -> SessionController:
        if self._controller is None:
            raise RuntimeError("Aucune séance active")
        return self._controller

    @property
    def local_id(self) -> str:
        return self.controller.local_id

    @property
    def state(self) -> SessionState:
        return self.controller.state

    @property
    def backend_session_id(self) -> str | None:
        return self.controller.context.get("backend_session_id")

    @property
    def pipeline(self) -> RecordingPipeline | None:
        """Pipeline actif (``None`` hors enregistrement) ; lecture seule (P09)."""
        return self._pipeline

    # -- démarrage ------------------------------------------------------------

    async def start(
        self,
        options: StartOptions,
        pipeline_factory: PipelineFactory,
        stream: AsyncIterator[SampleFrame],
        events: AsyncIterator[AdapterEvent] | None = None,
    ) -> SessionController:
        """Crée la séance backend, démarre le pipeline et passe en ``recording``.

        ``pipeline_factory`` reçoit l'identifiant de la séance backend : les
        blocs de l'outbox sont clés par cet identifiant (envoi P07).
        """
        log = get_logger()
        if options.setup_id is not None and options.channels is not None:
            raise PreparationError("Placement : setup et canaux manuels sont exclusifs.")
        if options.session_type == "calibration" and (
            options.setup_id is None or options.calibration_type is None
        ):
            raise PreparationError(
                "Une séance de calibration exige un placement et un type de calibration."
            )

        controller = SessionController(self._outbox, self._bus)
        await controller.create(athlete_id=options.athlete_id)
        await controller.transition(SessionState.PREPARING)
        try:
            payload: dict[str, Any] = {
                "session_type": options.session_type,
                "athlete": options.athlete_id,
            }
            if options.setup_id is not None:
                payload["setup"] = options.setup_id
                if options.calibration_type is not None:
                    payload["calibration_type"] = options.calibration_type
            elif options.channels is not None:
                payload["channels"] = options.channels
            else:
                self._bus.publish(
                    SessionEventKind.ALERT,
                    session_id=controller.local_id,
                    message="Séance sans placement déclaré (setup_not_declared).",
                    code="setup_not_declared",
                )

            session = await self._client.create_session(payload)
            if options.channels is not None:
                await self._client.replace_session_channels(session.id, options.channels)
            if options.device_ids:
                await self._client.replace_session_devices(session.id, list(options.device_ids))
            await self._client.start_session(session.id)
        except (BackendError, PreparationError):
            await controller.transition(SessionState.FAILED)
            raise

        await controller.set_context(
            backend_session_id=session.id,
            session_type=options.session_type,
            setup_id=options.setup_id,
        )
        await controller.transition(SessionState.READY)

        if self._platform is not None:
            self._platform.prevent_sleep()
            self._sleep_prevented = True

        pipeline = pipeline_factory(session.id)
        gate = FrameGate(stream)
        gate.start()
        await pipeline.start(gate)
        await controller.transition(SessionState.RECORDING)
        self._controller = controller
        self._pipeline = pipeline
        self._gate = gate
        if events is not None:
            self._watchdog_task = asyncio.create_task(self._watch_sensor(events))
        log.info("orchestrator.recording", local_id=controller.local_id, session_id=session.id)
        return controller

    # -- arrêt et complétion ----------------------------------------------------

    async def stop(self) -> StopOutcome:
        """Arrêt normal : flux fermé, buffer vidé, accusés attendus, ``complete``."""
        state = self.state
        if state not in (SessionState.RECORDING, SessionState.NEEDS_ATTENTION):
            raise RuntimeError(f"Impossible d'arrêter depuis l'état {state.value}")
        await self.controller.transition(SessionState.STOPPING)
        self._cancel_watchdog()
        if self._gate is not None:
            self._gate.close()
        if self._pipeline is not None:
            await self._pipeline.stop()
        await self.controller.transition(SessionState.FLUSHING)
        return await self._flush_and_complete()

    async def suspend(self) -> None:
        """Arrêt propre du processus en cours d'enregistrement (P09, SIGTERM).

        Ferme le flux capteur et arrête le pipeline **sans** transition :
        l'état ``recording`` reste persisté. À la reprise, la séance est
        récupérée par :meth:`recoverable` puis terminée via
        :meth:`finish_after_crash` (le flux capteur ne reprend pas).
        """
        if self.state not in (SessionState.RECORDING, SessionState.NEEDS_ATTENTION):
            return
        self._cancel_watchdog()
        if self._gate is not None:
            self._gate.close()
        if self._pipeline is not None:
            await self._pipeline.stop()

    async def resume_completion(self) -> StopOutcome:
        """Reprise de la complétion (état ``flushing``/``completing`` persisté)."""
        state = self.state
        if state not in (SessionState.FLUSHING, SessionState.COMPLETING):
            raise RuntimeError(f"Reprise impossible depuis l'état {state.value}")
        # Re-vidage d'abord : la complétion peut avoir été reportée avec des
        # blocs encore non envoyés (réseau coupé pendant l'arrêt).
        result = await self._wait_acks()
        if result is not None:
            return result
        return await self._complete_session()

    async def finish_after_crash(self) -> StopOutcome:
        """Séance ``recording`` après un crash : le flux capteur est mort.

        On ne reprend pas l'enregistrement (doc P08) : on vide l'outbox,
        vérifie l'ingestion et termine la séance.
        """
        if self.state is not SessionState.RECORDING:
            raise RuntimeError("Reprise de crash impossible hors recording")
        await self.controller.transition(SessionState.STOPPING, reason="crash")
        await self.controller.transition(SessionState.FLUSHING)
        return await self._flush_and_complete()

    async def force_finish(self) -> StopOutcome:
        """« Forcer la fin (perte déclarée) » : perte comptée, séance terminée."""
        log = get_logger()
        session_id = self._require_backend_id()
        lost = await self._outbox.reject_session(session_id, "forced_finish")
        if lost:
            log.warning(
                "orchestrator.perte_declaree",
                local_id=self.local_id,
                blocs_pertes=lost,
            )
            self._bus.publish(
                SessionEventKind.ALERT,
                session_id=self.local_id,
                message=f"Fin forcée : {lost} bloc(s) non envoyé(s), perte déclarée.",
                code="forced_finish",
                lost_blocks=lost,
            )
        return await self._complete_session()

    async def cancel(self) -> SessionState:
        """Annulation locale (+ ``cancel`` backend si joignable)."""
        log = get_logger()
        session_id = self.backend_session_id
        self._cancel_watchdog()
        if self._gate is not None:
            self._gate.close()
        if self._pipeline is not None and self.state is SessionState.RECORDING:
            await self._pipeline.stop()
        if session_id is not None:
            try:
                await self._client.cancel_session(session_id)
            except BackendError as exc:
                log.warning("orchestrator.cancel_backend", error=type(exc).__name__)
        state = await self.controller.transition(SessionState.CANCELLED, reason="user")
        self._release_sleep()
        return state

    async def resume_recording(self) -> SessionState:
        """« Attendre » : le capteur est de retour, on reprend l'enregistrement."""
        if self.state is not SessionState.NEEDS_ATTENTION:
            raise RuntimeError("Reprise d'enregistrement impossible hors needs_attention")
        return await self.controller.transition(SessionState.RECORDING, reason="capteur_reconnecte")

    # -- marqueurs ----------------------------------------------------------------

    async def add_marker(self, kind: str, text: str | None = None) -> int:
        """Ajoute un marqueur (doc P08).

        ``offset_ms`` est calculé avec l'horloge d'acquisition de l'appareil
        principal ; la persistance passe par la file d'annotations (reprise).
        """
        if kind not in MARKER_KINDS:
            raise ValueError(f"Type de marqueur inconnu : {kind}")
        if self.state not in (SessionState.RECORDING, SessionState.NEEDS_ATTENTION):
            raise RuntimeError("Marqueur possible uniquement pendant l'enregistrement")
        pipeline = self._pipeline
        clock = pipeline.buffer.primary_clock if pipeline is not None else None
        if clock is None:
            raise RuntimeError("Horloge d'acquisition indisponible")
        offset_ms = int(clock.elapsed_seconds() * 1000)
        session_id = self.backend_session_id
        if session_id is None:
            raise RuntimeError("Séance backend inconnue")
        payload = {"kind": kind, "text": text, "offset_ms": offset_ms}
        annotation_id = await self._outbox.enqueue_annotation(session_id, payload)
        self._bus.publish(
            SessionEventKind.MARKER_ADDED,
            session_id=self.local_id,
            marker_kind=kind,
            offset_ms=offset_ms,
        )
        return annotation_id

    async def start_calibration(self, plan: CalibrationPlan) -> asyncio.Task[int]:
        """Lance la calibration guidée (séance ``calibration`` en cours)."""
        if self.state is not SessionState.RECORDING:
            raise RuntimeError("Calibration impossible hors enregistrement")
        if self.controller.context.get("session_type") != "calibration":
            raise RuntimeError("Calibration réservée aux séances de calibration")
        return asyncio.create_task(CalibrationRunner().run(self, plan))

    # -- surveillance capteur ----------------------------------------------------

    async def _watch_sensor(self, events: AsyncIterator[AdapterEvent]) -> None:
        """Suit les connexions du capteur (doc P08 : séance continue, trou enregistré)."""
        loop = asyncio.get_running_loop()
        grace_task: asyncio.Task[None] | None = None
        cancelled = False
        try:
            async for event in events:
                if event.kind is AdapterEventKind.DISCONNECTED:
                    self._disconnected_at = loop.time()
                    self._bus.publish(
                        SessionEventKind.SENSOR_DISCONNECTED, session_id=self.local_id
                    )
                    grace_task = asyncio.create_task(self._reconnect_grace())
                elif event.kind is AdapterEventKind.CONNECTED and self._disconnected_at is not None:
                    self._disconnected_at = None
                    if grace_task is not None:
                        grace_task.cancel()
                        grace_task = None
                    self._bus.publish(SessionEventKind.SENSOR_CONNECTED, session_id=self.local_id)
                    if self.state is SessionState.NEEDS_ATTENTION:
                        await self.controller.transition(
                            SessionState.RECORDING, reason="capteur_reconnecte"
                        )
        except asyncio.CancelledError:
            cancelled = True
            raise
        finally:
            if grace_task is not None:
                if cancelled:
                    # Arrêt de la séance : la grâce n'a plus d'objet.
                    grace_task.cancel()
                else:
                    # Flux terminé proprement (capteur parti, pas de reconnexion) :
                    # laisser la grâce se dérouler pour que la transition vers
                    # ``needs_attention`` ait bien lieu.
                    try:
                        await grace_task
                    except asyncio.CancelledError:
                        grace_task.cancel()
                        raise

    async def _reconnect_grace(self) -> None:
        """Délai de reconnexion dépassé → ``needs_attention`` + décision demandée."""
        await asyncio.sleep(self._reconnect_grace_s)
        if self._disconnected_at is None or self.state is not SessionState.RECORDING:
            return
        await self.controller.transition(SessionState.NEEDS_ATTENTION, reason="capteur_absent")
        self._bus.publish(
            SessionEventKind.DECISION_REQUIRED,
            session_id=self.local_id,
            options=list(SENSOR_DECISION_OPTIONS),
            reason="capteur_absent",
        )

    def _cancel_watchdog(self) -> None:
        if self._watchdog_task is not None and not self._watchdog_task.done():
            self._watchdog_task.cancel()
        self._watchdog_task = None

    # -- internes ---------------------------------------------------------------

    def _require_backend_id(self) -> str:
        session_id = self.backend_session_id
        if session_id is None:
            raise RuntimeError("Séance locale sans identifiant backend")
        return session_id

    def _release_sleep(self) -> None:
        if self._sleep_prevented and self._platform is not None:
            self._platform.allow_sleep()
            self._sleep_prevented = False

    async def _wait_acks(self) -> StopOutcome | None:
        """Attend l'accusé de tous les blocs ; ``None`` si tout est acké.

        Retourne un ``StopOutcome`` en cas d'arrêt anticipé (réseau manquant
        sans progression, ou délai maximal atteint → décision demandée).
        """
        log = get_logger()
        session_id = self._require_backend_id()
        loop = asyncio.get_running_loop()
        deadline = loop.time() + self._flush_deadline_s
        last_progress = loop.time()
        while True:
            stats = await self._outbox.pending_stats(session_id)
            remaining = stats.pending_blocks + stats.inflight_blocks
            self._bus.publish(
                SessionEventKind.UPLOAD_PROGRESS,
                session_id=self.local_id,
                pending=stats.pending_blocks,
                inflight=stats.inflight_blocks,
                acked=stats.acked_blocks,
            )
            if remaining == 0:
                return None
            try:
                await self._uploader.pump_session(session_id)
            except Conflict:
                # Séance annulée/terminée depuis le web (doc P08) : arrêt propre.
                return await self._handle_web_conflict(remaining)
            except BackendError as exc:
                log.warning("orchestrator.flush_offline", error=type(exc).__name__)
                return await self._defer_completion(remaining, offline=True)
            after = await self._outbox.pending_stats(session_id)
            progressed = (
                after.acked_blocks > stats.acked_blocks
                or (after.pending_blocks + after.inflight_blocks) < remaining
            )
            if progressed:
                last_progress = loop.time()
            if loop.time() >= deadline:
                self._bus.publish(
                    SessionEventKind.DECISION_REQUIRED,
                    session_id=self.local_id,
                    options=list(DECISION_OPTIONS),
                    reason="delai_maximal_atteint",
                    unsent_blocks=remaining,
                )
                return await self._defer_completion(remaining, offline=False, deadline=True)
            if not progressed:
                if loop.time() - last_progress >= self._flush_stall_s:
                    # Aucune progression depuis un moment (aucun bloc reçu ni
                    # rejeté), alors que des envois peuvent être en cours dans
                    # une boucle d'envoi concurrente : le réseau est probable-
                    # ment coupé — on persiste ``completing`` plutôt que
                    # d'attendre le délai maximal.
                    log.warning("orchestrator.flush_no_progress", remaining=remaining)
                    return await self._defer_completion(remaining, offline=True)
                # Pas encore de progression : des accusés peuvent être en route
                # (envoi concurrent ou propre) — on laisse le temps au retour.
                await asyncio.sleep(0.1)

    async def _defer_completion(
        self, remaining: int, *, offline: bool, deadline: bool = False
    ) -> StopOutcome:
        """Persiste ``completing`` (reprise automatique ou décision utilisateur)."""
        if self.state is not SessionState.COMPLETING:
            await self.controller.transition(SessionState.COMPLETING, reason="complétion_reportée")
        return StopOutcome(
            state=SessionState.COMPLETING,
            completed=False,
            offline=offline,
            deadline_reached=deadline,
            unsent_blocks=remaining,
        )

    async def _web_status(self, session_id: str) -> str | None:
        """Statut backend de la séance, ou ``None`` si injoignable."""
        try:
            info = await self._client.get_session(session_id)
            return info.status
        except BackendError as exc:
            get_logger().warning("orchestrator.web_status", error=type(exc).__name__)
            return None

    async def _handle_web_conflict(self, remaining: int) -> StopOutcome:
        """``409`` en fin de séance : arrêt propre selon l'état backend (doc P08)."""
        session_id = self._require_backend_id()
        status = await self._web_status(session_id)
        if status == "cancelled":
            target = SessionState.CANCELLED
            message = "Séance annulée depuis le web."
        elif status == "completed":
            target = SessionState.DONE
            message = "Séance terminée depuis le web."
        else:
            get_logger().warning("orchestrator.web_conflict", status=status)
            return await self._defer_completion(remaining, offline=False)
        if self.state is not SessionState.COMPLETING:
            await self.controller.transition(SessionState.COMPLETING, reason="fermée_web")
        await self.controller.transition(target, reason="fermée_web")
        self._bus.publish(
            SessionEventKind.ALERT, session_id=self.local_id, message=message, code="session_web"
        )
        self._release_sleep()
        return StopOutcome(state=target, completed=status == "completed", offline=False)

    async def _flush_and_complete(self) -> StopOutcome:
        result = await self._wait_acks()
        if result is not None:
            return result
        return await self._complete_session()

    async def _complete_session(self) -> StopOutcome:
        """``completing`` : vérification ingestion, ``complete``, purge."""
        log = get_logger()
        session_id = self._require_backend_id()
        if self.state is not SessionState.COMPLETING:
            await self.controller.transition(SessionState.COMPLETING)
        stats = await self._outbox.pending_stats(session_id)
        try:
            purge = await self._uploader.verify_and_purge(session_id)
            if purge.unsent_blocks > 0:
                # Aucune complétion tant que des blocs restent non envoyés :
                # pas de perte silencieuse (doc P08, règle « écrire avant d'envoyer »).
                log.warning(
                    "orchestrator.completing_unsent",
                    session_id=session_id,
                    unsent=purge.unsent_blocks,
                    reason=purge.reason,
                )
                return StopOutcome(
                    state=SessionState.COMPLETING,
                    completed=False,
                    offline=False,
                    unsent_blocks=purge.unsent_blocks,
                )
            await self._send_annotations(session_id)
            await self._client.complete_session(session_id)
        except Conflict:
            # Déjà fermée depuis le web : arrêt propre et message (doc P08).
            status = await self._web_status(session_id)
            if status in ("completed", "cancelled"):
                target = SessionState.DONE if status == "completed" else SessionState.CANCELLED
                await self.controller.transition(target, reason="fermée_web")
                self._bus.publish(
                    SessionEventKind.ALERT,
                    session_id=self.local_id,
                    message=f"Séance {status} depuis le web.",
                    code="session_web",
                )
                self._release_sleep()
                return StopOutcome(state=target, completed=status == "completed", offline=False)
            return StopOutcome(
                state=SessionState.COMPLETING,
                completed=False,
                offline=False,
                unsent_blocks=stats.pending_blocks + stats.inflight_blocks,
            )
        except BackendError as exc:
            # Réseau manquant : état ``completing`` persisté, reprise automatique.
            log.warning("orchestrator.completing_offline", error=type(exc).__name__)
            self._bus.publish(
                SessionEventKind.ALERT,
                session_id=self.local_id,
                message="Réseau indisponible en fin de séance : complétion reportée.",
                code="completing_offline",
            )
            return StopOutcome(
                state=SessionState.COMPLETING,
                completed=False,
                offline=True,
                deadline_reached=False,
                unsent_blocks=stats.pending_blocks + stats.inflight_blocks,
            )
        await self._outbox.purge_annotations(session_id)
        await self.controller.transition(SessionState.DONE, reason="completed")
        self._release_sleep()
        log.info("orchestrator.done", local_id=self.local_id, purged=purge.purged)
        return StopOutcome(
            state=SessionState.DONE, completed=True, offline=False, deadline_reached=False
        )

    async def _send_annotations(self, session_id: str) -> int:
        """Envoie la file d'annotations (mêmes garanties de reprise que les blocs)."""
        sent = 0
        while True:
            rows = await self._outbox.claim_annotations(session_id)
            if not rows:
                break
            for row in rows:
                try:
                    await self._client.create_annotation(session_id, row["payload"])
                except BackendError:
                    # Laisse ``inflight`` : relâché par la reprise au démarrage.
                    raise
                await self._outbox.mark_annotation_done(row["id"])
                sent += 1
        return sent
