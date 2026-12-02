"""P09 — AgentCore : câblage du cœur headless derrière l'API locale.

Le cœur possède toutes les dépendances (authentification, outbox, uploader,
capteurs, séance). L'application FastAPI (:mod:`emg_agent.control.api`) et le
daemon (:mod:`emg_agent.control.daemon`) sont de simples clients de ce module :
aucune logique métier n'est dupliquée ici, tout est délégué aux modules P04-P08.
"""

from __future__ import annotations

import asyncio
import contextlib
import shutil
import time
from collections.abc import AsyncGenerator, AsyncIterator, Callable, Coroutine, Sequence
from dataclasses import dataclass
from pathlib import Path
from typing import Any

import httpx
import structlog

from emg_agent import paths
from emg_agent.adapters.base import SensorAdapter
from emg_agent.adapters.types import SampleFrame
from emg_agent.authentication.device_flow import (
    DeviceCodeInfo,
    DeviceFlowCancelled,
    run_device_flow,
)
from emg_agent.authentication.session import AuthSession, SessionAuth
from emg_agent.authentication.token_store import TokenStore
from emg_agent.config import Settings, save_config
from emg_agent.devices.manager import DeviceManager, ManagedConnection
from emg_agent.monitoring.metrics import MetricsRegistry
from emg_agent.monitoring.watchdog import HealthSnapshot, Watchdog, WatchdogConfig
from emg_agent.platform import get_platform
from emg_agent.sessions.controller import SessionState
from emg_agent.sessions.events import EventBus, SessionEventKind
from emg_agent.sessions.orchestrator import (
    SessionOrchestrator,
    StartOptions,
    StopOutcome,
)
from emg_agent.storage.outbox import OutboxStore
from emg_agent.transport.client import (
    BackendClient,
    BackendError,
    ProtocolInfo,
    ProtocolTooOld,
)
from emg_agent.transport.connection import ConnectionManager, ConnectionState
from emg_agent.transport.uploader import Uploader


@dataclass
class LoginState:
    """État du flux « device code » piloté par l'API (P09)."""

    phase: str = "idle"  # idle | awaiting_approval | completed | cancelled | failed
    user_code: str | None = None
    verification_uri: str | None = None
    error: str | None = None


def _autostart_enabled() -> bool:
    """État de l'autostart (LaunchAgent sous macOS, P14) ; ``False`` si non géré."""
    try:
        return get_platform().autostart_is_enabled()
    except OSError:
        return False


class AgentCore:
    """Cœur du module : authentification, outbox, envoi, capteurs, séance."""

    def __init__(
        self,
        config: Settings,
        *,
        outbox_path: Path | None = None,
        adapters: Sequence[SensorAdapter] = (),
        http_transport: httpx.AsyncBaseTransport | None = None,
        token_store: TokenStore | None = None,
        login_sleep: Callable[[float], Coroutine[Any, Any, None]] | None = None,
        login_now: Callable[[], float] | None = None,
    ) -> None:
        """Assemble le cœur. ``login_sleep``/``login_now`` : injection du temps
        pour le flux device code (tests avec horloge pilotable)."""
        self.config = config
        self.base_url = str(config.api_base_url).rstrip("/")
        self.bus = EventBus()
        self.metrics = MetricsRegistry()
        self.outbox = OutboxStore(outbox_path or paths.data_dir() / "agent.db")
        self.devices = DeviceManager()
        for adapter in adapters:
            self.devices.register(adapter)

        self._token_store = token_store or TokenStore(self.base_url)
        self._token_client = httpx.AsyncClient(transport=http_transport, base_url=self.base_url)
        self.auth = AuthSession(self._token_client, self.base_url, self._token_store)
        auth = SessionAuth(self.auth)
        self.client = BackendClient(
            self.base_url,
            auth=auth,
            client=httpx.AsyncClient(
                transport=http_transport, base_url=f"{self.base_url}/api/v1", auth=auth
            ),
        )
        self.connection = ConnectionManager(
            self.client, on_state_change=self._on_conn_state, on_warn=self._on_conn_warn
        )
        self.uploader = Uploader(
            self.client,
            self.outbox,
            connection=self.connection,
            on_alert=self._on_upload_alert,
            metrics=self.metrics,
        )

        self.orchestrator: SessionOrchestrator | None = None
        self._last_quality: tuple[int, int, int] | None = None
        self._sensor_connected_ever = False
        self._last_conn_state: ConnectionState | None = None
        # Dernière tentative d'enregistrement backend par capteur (par
        # identifiant) : {"device_id": str|None, "synced": bool, "error": str|None}.
        # Exposé via ``sensors_list`` : c'est le « synchro backend » de P08.
        self._backend_sync: dict[str, dict[str, Any]] = {}
        # Information de mise à jour (P14) : ``unknown`` au démarrage, puis
        # ``available`` (upgrade_url signalé par le backend) ou ``required`` (426).
        self._update_info: dict[str, Any] = {"state": "unknown", "upgrade_url": None}
        self._live_queue: asyncio.Queue[SampleFrame | None] | None = None
        self._login = LoginState()
        self._login_sleep = login_sleep or asyncio.sleep
        self._login_now = login_now or time.monotonic
        self._login_task: asyncio.Task[None] | None = None
        self._login_cancel = asyncio.Event()
        self._stop = asyncio.Event()
        self._tasks: list[asyncio.Task[None]] = []

    # -- cycle de vie -----------------------------------------------------------

    async def start(self) -> None:
        """Restaure la session d'authentification et lance les boucles d'envoi."""
        log = structlog.get_logger()
        pair = await self._token_store.load()
        if pair is not None:
            await self.auth.restore(pair)
        await self._probe_update_info()  # P14 : « mise à jour disponible ? » au démarrage
        self._stop.clear()
        self._tasks.append(asyncio.create_task(self._uploader_loop(), name="emg-uploader"))
        self._tasks.append(
            asyncio.create_task(self.connection.probe_loop(self._stop), name="emg-probe")
        )
        self._tasks.append(asyncio.create_task(self._events_listener(), name="emg-metrics"))
        watchdog = Watchdog(
            WatchdogConfig(),
            snapshot_provider=self._watchdog_snapshot,
            on_alert=self._emit_alert,
            on_resume=self._on_watchdog_resume,
        )
        self._tasks.append(asyncio.create_task(watchdog.run(self._stop), name="emg-watchdog"))
        recovered = await SessionOrchestrator.recoverable(
            client=self.client, outbox=self.outbox, uploader=self.uploader, bus=self.bus
        )
        if recovered:
            self.orchestrator = recovered[0]
            log.info(
                "core.session_recuperee",
                local_id=self.orchestrator.local_id,
                state=self.orchestrator.state.value,
            )
            if len(recovered) > 1:
                self._emit_alert(
                    "multiple_sessions_recoverable",
                    f"{len(recovered)} séances récupérables ; la première est active.",
                )

    async def shutdown(self) -> None:
        """Arrêt propre (SIGTERM/SIGINT) : vider l'outbox, **jamais** terminer.

        Une séance en cours reste ``recording`` dans l'état persisté : la
        prochaine remise en route la récupère et propose de la terminer
        (``finish_after_crash``). Les blocs déjà écrits sont intacts.
        """
        log = structlog.get_logger()
        self._stop.set()
        if self._login_task is not None and not self._login_task.done():
            self._login_cancel.set()
            with contextlib.suppress(asyncio.TimeoutError, Exception):
                await asyncio.wait_for(self._login_task, timeout=5.0)
        for task in self._tasks:
            task.cancel()
        await asyncio.gather(*self._tasks, return_exceptions=True)
        self._tasks.clear()

        orch = self.orchestrator
        if orch is not None and orch.state in (
            SessionState.RECORDING,
            SessionState.NEEDS_ATTENTION,
        ):
            await orch.suspend()
            log.info("core.arret_en_cours_d_enregistrement", local_id=orch.local_id)

        # Dernier passage sur l'outbox (borné) : envoyer ce qui peut l'être.
        try:
            sessions = await self.outbox.sessions_with_unsent_blocks()
            for session_id in sessions:
                await asyncio.wait_for(self.uploader.pump_session(session_id), timeout=10.0)
        except (TimeoutError, BackendError, OSError):
            log.warning("core.arret_envoi_partiel")

        await self.devices.close()
        await self.client.aclose()
        await self._token_client.aclose()
        await self.outbox.aclose()

    async def _events_listener(self) -> None:
        """Compte les reconnexions capteur depuis le bus (P13)."""
        queue = self.bus.subscribe()
        try:
            while True:
                event = await queue.get()
                if event.kind is SessionEventKind.SENSOR_CONNECTED:
                    if self._sensor_connected_ever:
                        self.metrics.inc("sensor_reconnections")
                    self._sensor_connected_ever = True
        except asyncio.CancelledError:
            raise
        finally:
            self.bus.unsubscribe(queue)

    async def _uploader_loop(self) -> None:
        """Boucle d'envoi tolérante : le backend peut être absent au démarrage."""
        log = structlog.get_logger()
        while not self._stop.is_set():
            try:
                await self.uploader.run(self._stop)
                return
            except asyncio.CancelledError:
                raise
            except ProtocolTooOld as exc:
                # 426 (contrat P07) : arrêt bloquant — inutile de réessayer à
                # la même version ; le daemon reste pilotable pour afficher l'alerte.
                self._mark_update_required(exc)
                return
            except Exception as exc:
                if self._stop.is_set():
                    return
                log.warning("core.uploader_redemarrage", erreur=str(exc))
                try:
                    await asyncio.wait_for(self._stop.wait(), timeout=5.0)
                except TimeoutError:
                    continue

    # -- authentification -------------------------------------------------------

    async def start_login(self) -> LoginState:
        """Démarrer le flux « device code » (no-op si déjà connecté)."""
        if self.auth.pair is not None or self._login_task is not None:
            return self._login
        self._login = LoginState(phase="awaiting_approval")
        self._login_cancel.clear()

        async def _run() -> None:
            log = structlog.get_logger()
            try:
                pair = await run_device_flow(
                    self._token_client,
                    self.base_url,
                    on_code=self._on_device_code,
                    cancel_event=self._login_cancel,
                    sleep=self._login_sleep,
                    now=self._login_now,
                )
                await self.auth.login(pair)
                self._login.phase = "completed"
            except asyncio.CancelledError:
                self._login.phase = "cancelled"
                raise
            except DeviceFlowCancelled:
                self._login.phase = "cancelled"
            except Exception as exc:
                log.warning("core.login_echec", erreur=str(exc))
                self._login.phase = "failed"
                self._login.error = str(exc)

        self._login_task = asyncio.create_task(_run(), name="emg-login")
        return self._login

    def login_status(self) -> LoginState:
        if self.auth.pair is not None and self._login.phase != "awaiting_approval":
            return LoginState(phase="completed")
        if self._login_task is not None and self._login_task.done():
            return self._login
        return self._login

    async def cancel_login(self) -> LoginState:
        self._login_cancel.set()
        task = self._login_task
        if task is not None:
            await asyncio.gather(task, return_exceptions=True)
        if self.auth.pair is None and self._login.phase == "awaiting_approval":
            self._login.phase = "cancelled"
        return self._login

    async def logout(self) -> None:
        await self.auth.logout()

    def _on_device_code(self, info: DeviceCodeInfo) -> None:
        self._login.user_code = info.user_code
        self._login.verification_uri = info.verification_uri
        self.bus.publish(SessionEventKind.ALERT, code="device_code", message=info.user_code)

    def _on_conn_state(self, state: object) -> None:
        if (
            self._last_conn_state in (ConnectionState.OFFLINE, ConnectionState.REAUTH_REQUIRED)
            and state is ConnectionState.ONLINE
        ):
            self.metrics.inc("backend_reconnections")
        self._last_conn_state = state  # type: ignore[assignment]
        self.bus.publish(SessionEventKind.STATE_CHANGED, scope="connection", state=str(state))

    def _emit_alert(self, code: str, message: str) -> None:
        """Émet une alerte sur le bus et compte la métrique (P13)."""
        self.metrics.inc("alerts_emitted")
        self.bus.publish(SessionEventKind.ALERT, code=code, message=message)

    def _on_conn_warn(self, message: str) -> None:
        self._emit_alert("clock_skew", message)

    def _on_upload_alert(self, message: str) -> None:
        self._emit_alert("upload", message)

    # -- information de mise à jour (P14) -----------------------------------------

    def _apply_protocol_info(self, info: ProtocolInfo) -> None:
        """Le backend signale une ``upgrade_url`` → « mise à jour disponible »."""
        if info.upgrade_url:
            self._update_info = {"state": "available", "upgrade_url": info.upgrade_url}

    def _mark_update_required(self, exc: ProtocolTooOld) -> None:
        """426 : version du module sous le minimum supporté → « requise »."""
        url = exc.upgrade_url
        self._update_info = {"state": "required", "upgrade_url": url}
        message = "Mise à jour requise : version du module trop ancienne."
        if url:
            message += f" {url}"
        self._emit_alert("update_required", message)

    async def _probe_update_info(self) -> None:
        """Probe best-effort de ``/protocol/`` au démarrage (bornée, silencieuse)."""
        try:
            info = await asyncio.wait_for(self.uploader.refresh_limits(), timeout=5.0)
        except (BackendError, OSError, TimeoutError):
            return  # Backend absent : « unknown », re-probé à chaque envoi.
        self._apply_protocol_info(info)

    async def _watchdog_snapshot(self) -> HealthSnapshot:
        """Instantané de santé pour le chien de garde (P13)."""
        orch = self.orchestrator
        frames: int | None = None
        if orch is not None and orch.pipeline is not None:
            frames = orch.pipeline.quality.frames_received
        stats = await self.outbox.pending_stats()
        usage = await asyncio.to_thread(shutil.disk_usage, paths.data_dir())
        return HealthSnapshot(
            sensor_connected=any(c.connected for c in self.devices.list_connections()),
            frames_received=frames,
            pending_blocks=stats.pending_blocks,
            inflight_blocks=stats.inflight_blocks,
            blocks_acked=self.metrics.counter("blocks_acked"),
            disk_free_mb=usage.free / (1024 * 1024),
            clock_skew_ms=self.connection.clock_skew_ms,
        )

    async def _on_watchdog_resume(self, gap_s: float) -> None:
        """Réveil après veille : le trou est consigné (P13).

        La reconnexion capteur et la re-vérification réseau sont assurées par
        les boucles existantes (``_watch_sensor``, probe loop du backend) ;
        ici on ne fait que tracer l'écart et l'exposer.
        """
        self.metrics.inc("sleep_wake_events")
        self.metrics.record_latency("sleep_gap_s", gap_s * 1000)
        self._emit_alert(
            "resume", f"Réveil après {gap_s:.0f} s de veille : trou d'acquisition consigné."
        )

    # -- capteurs ---------------------------------------------------------------

    async def scan_sensors(self) -> list[dict[str, Any]]:
        descriptors = await self.devices.scan()
        connected = {c.descriptor.identifier for c in self.devices.list_connections()}
        return [
            {
                "identifier": d.identifier,
                "name": d.name,
                "transport": d.transport.value,
                "connected": d.identifier in connected,
            }
            for d in descriptors
        ]

    def sensors_list(self) -> list[dict[str, Any]]:
        result: list[dict[str, Any]] = []
        for conn in self.devices.list_connections():
            info = conn.info
            channels = (
                [
                    {
                        "id": c.id,
                        "data_type": c.data_type.value,
                        "units": c.units,
                        "sample_rate": c.sample_rate,
                    }
                    for c in info.channels
                ]
                if info is not None
                else []
            )
            sync = self._backend_sync.get(conn.descriptor.identifier)
            result.append(
                {
                    "identifier": conn.descriptor.identifier,
                    "name": conn.descriptor.name,
                    "connected": conn.connected,
                    "channels": channels,
                    # Deux preuves distinctes pour l'utilisateur (P08) :
                    # en ligne = bluetooth ; synchro = enregistré au backend.
                    "backend_synced": bool(sync and sync.get("synced")),
                    "device_id": sync.get("device_id") if sync else None,
                    "backend_sync_error": sync.get("error") if sync else None,
                }
            )
        return result

    def _record_backend_sync(self, identifier: str, result: dict[str, Any]) -> None:
        """Consigne la dernière tentative d'enregistrement backend d'un capteur."""
        self._backend_sync[identifier] = {
            "device_id": result.get("device_id"),
            "synced": bool(result.get("device_registered")),
            "error": result.get("registration_error"),
        }

    def _forget_backend_sync(self, identifier: str) -> None:
        self._backend_sync.pop(identifier, None)

    async def connect_sensor(self, identifier: str) -> dict[str, Any]:
        for conn in self.devices.list_connections():
            if conn.descriptor.identifier == identifier:
                # Connexion déjà établie : on rapporte l'état d'enregistrement
                # réel (idempotent — le lien existant est retrouvé).
                registration = await self._register_sensor_device(conn)
                self._record_backend_sync(identifier, registration)
                return {
                    "identifier": identifier,
                    "name": conn.descriptor.name,
                    "connected": True,
                    **registration,
                    "backend_synced": bool(registration.get("device_registered")),
                    "backend_sync_error": registration.get("registration_error"),
                }
        descriptor = next(
            (d for d in await self.devices.scan() if d.identifier == identifier), None
        )
        if descriptor is None:
            raise SensorNotFoundError(identifier)
        conn = await self.devices.connect(descriptor)
        registration = await self._register_sensor_device(conn)
        self._record_backend_sync(identifier, registration)
        return {
            "identifier": identifier,
            "name": conn.descriptor.name,
            "connected": True,
            **registration,
            "backend_synced": bool(registration.get("device_registered")),
            "backend_sync_error": registration.get("registration_error"),
        }

    async def _register_sensor_device(self, conn: ManagedConnection) -> dict[str, Any]:
        """Enregistrement best-effort du capteur côté backend.

        Le relay est le seul auteur d'écriture de capteurs : le backend stocke
        ce catalogue (le frontend n'enregistre rien — il affiche ce que le
        relay enregistre). Best-effort : la connexion reste valide même si
        l'enregistrement échoue (réseau absent, pas de numéro de série, modèle
        absent du catalogue) — l'échec est rapporté dans la réponse, les logs
        et une alerte, jamais masqué ni forcé.

        ``PreparationDeviceError`` porte une erreur de configuration (pas de
        série, modèle absent) avec un message actionnable ; ``BackendError``
        couvre backend absent/indisponible ou authentification.
        """
        log = structlog.get_logger()
        try:
            device_id = await self._link_backend_device(conn)
        except PreparationDeviceError as exc:
            log.warning("core.sensor_enregistrement_refuse", erreur=str(exc))
            self._emit_alert("sensor_registration_failed", str(exc))
            return {
                "device_id": None,
                "device_registered": False,
                "registration_error": str(exc),
            }
        except BackendError as exc:
            log.warning("core.sensor_enregistrement_indisponible", erreur=str(exc))
            return {
                "device_id": None,
                "device_registered": False,
                "registration_error": str(exc),
            }
        return {"device_id": device_id, "device_registered": True, "registration_error": None}

    async def disconnect_sensor(self, identifier: str) -> None:
        await self.devices.disconnect(identifier)
        self._forget_backend_sync(identifier)

    # -- catalogue backend ------------------------------------------------------

    async def list_athletes(self) -> list[dict[str, Any]]:
        page = await self.client.list_athletes()
        return [a.model_dump(mode="json") for a in page.results]

    async def list_setups(self) -> list[dict[str, Any]]:
        page = await self.client.list_setups()
        return [s.model_dump(mode="json") for s in page.results]

    # -- séance -----------------------------------------------------------------

    @property
    def session_state(self) -> SessionState | None:
        return self.orchestrator.state if self.orchestrator is not None else None

    async def prepare_session(
        self,
        *,
        athlete_id: str,
        setup_id: str | None = None,
        calibration_type: str | None = None,
        sensor_identifier: str | None = None,
    ) -> dict[str, Any]:
        """Préparation (P08) : scope, placement, lien capteur — sans effet de bord."""
        from emg_agent.sessions import preparation as prep

        athlete = await self.client.get_athlete(athlete_id)
        verdict = await prep.verify_write_scope(self.client, athlete)
        setup_ref = None
        if setup_id is not None:
            setup = await self.client.get_setup(setup_id)
            setup_ref = {"id": setup.id, "name": getattr(setup, "name", None)}
        elif setup_id is None and calibration_type is None:
            resolved = await prep.resolve_setup(self.client, athlete_id)
            if resolved is not None:
                setup_ref = {"id": resolved.id, "name": None}
        return {
            "athlete_id": athlete.id,
            "scope_ok": verdict.ok,
            "scope_detail": verdict.reason,
            "setup": setup_ref,
            "sensor_identifier": sensor_identifier,
            "calibration_type": calibration_type,
        }

    async def session_preflight(self) -> list[dict[str, Any]]:
        """Contrôles préalables (P08) : tous rapportés, pas de court-circuit.

        Sonde qualité ~3 s sur le capteur connecté si un l'est (les trames
        consommées par la sonde sont volontairement jetées avant la séance).
        """
        from emg_agent.collector.events import QualityReport
        from emg_agent.sessions import preparation as prep

        conns = self.devices.list_connections()
        quality = QualityReport()
        if conns:
            conn = conns[0]
            declared = None
            info = conn.info
            if info is not None and info.channels:
                declared = info.channels[0].sample_rate
            quality = await prep.probe_quality(
                conn.frames(), duration_s=3.0, declared_sample_rate=declared
            )
        checks = await prep.run_preflight(
            client=self.client,
            clock_skew_ms=self.connection.clock_skew_ms,
            sensor_connected=bool(conns),
            quality_report=quality,
            data_dir=paths.data_dir(),
            spool_max_mb=self.config.spool_max_mb,
        )
        return [{"name": c.name, "ok": c.ok, "detail": c.detail} for c in checks]

    async def session_start(
        self,
        *,
        athlete_id: str,
        setup_id: str | None = None,
        calibration_type: str | None = None,
        sensor_identifier: str | None = None,
    ) -> dict[str, Any]:
        """Démarre l'enregistrement (P08) : capteur connecté requis.

        Le placement est transparent : s'il n'est pas fourni explicitement et
        que la séance n'est pas une calibration (qui exige un placement choisi),
        le placement proposé (« même placement que la dernière fois ») est
        appliqué automatiquement — le code n'invente jamais un placement. Si
        aucune proposition n'existe, la séance démarre sans placement.
        """
        from emg_agent.pipeline import PipelineConfig, RecordingPipeline
        from emg_agent.sessions import preparation as prep

        if self.orchestrator is not None and self.session_state in _ACTIVE_STATES:
            raise SessionAlreadyActiveError()
        if setup_id is None and calibration_type is None:
            resolved = await prep.resolve_setup(self.client, athlete_id)
            if resolved is not None:
                setup_id = resolved.id
        conn = await self._require_sensor(sensor_identifier)
        sensor_info = conn.info
        if sensor_info is None:
            raise SensorNotFoundError(sensor_identifier or "?")
        try:
            device_id = await self._link_backend_device(conn)
        except Exception as exc:
            # Le lien backend est un préalable à la séance : on consigne la
            # raison sur le capteur (l'écran Capteurs la relaye) puis on
            # propage la erreur — le message reste affiché tel quel (P08).
            self._record_backend_sync(
                conn.descriptor.identifier,
                {
                    "device_id": None,
                    "device_registered": False,
                    "registration_error": str(exc),
                },
            )
            raise
        self._record_backend_sync(
            conn.descriptor.identifier,
            {
                "device_id": device_id,
                "device_registered": True,
                "registration_error": None,
            },
        )

        def factory(server_session_id: str) -> RecordingPipeline:
            cfg = PipelineConfig(
                session_id=server_session_id,
                device_id=device_id,
                sensor_info=sensor_info,
                connection_type=conn.descriptor.transport,
                block_duration_ms=self.config.block_duration_ms,
                sequence_store=self.outbox,
            )
            return RecordingPipeline(cfg, self.outbox)

        options = StartOptions(
            athlete_id=athlete_id,
            session_type="calibration" if calibration_type is not None else "training",
            setup_id=setup_id,
            calibration_type=calibration_type,
            device_ids=(device_id,),
        )
        orch = SessionOrchestrator(
            client=self.client, outbox=self.outbox, uploader=self.uploader, bus=self.bus
        )
        await orch.start(options, factory, self._tapped_stream(conn.frames()), events=conn.events())
        self.orchestrator = orch
        return {"local_id": orch.local_id, "state": orch.state.value}

    def _tapped_stream(self, stream: AsyncIterator[SampleFrame]) -> AsyncIterator[SampleFrame]:
        """Duplique le flux capteur vers la file « live » (décimé côté client).

        À la fin du flux, une sentinelle ``None`` est déposée pour que les
        consommateurs de ``live_stream`` s'arrêtent proprement."""
        queue: asyncio.Queue[SampleFrame | None] = asyncio.Queue(maxsize=128)
        self._live_queue = queue

        async def tapped() -> AsyncIterator[SampleFrame]:
            try:
                async for frame in stream:
                    if queue.full():
                        queue.get_nowait()  # on ne garde que les trames récentes
                    queue.put_nowait(frame)
                    yield frame
            finally:
                if queue.full():
                    queue.get_nowait()
                queue.put_nowait(None)  # sentinelle de fin de séance
                self._live_queue = None

        return tapped()

    async def session_stop(self) -> dict[str, Any]:
        return await self._outcome("stop")

    async def session_resume(self) -> dict[str, Any]:
        """Reprise (P08) : crash en ``recording`` → terminer sans reprendre le
        flux capteur ; ``flushing``/``completing`` → reprise de la complétion."""
        orch = self.orchestrator
        if orch is None:
            raise NoActiveSessionError()
        if orch.state is SessionState.RECORDING:
            return await self._outcome("finish_after_crash")
        return await self._outcome("resume_completion")

    async def session_force_finish(self) -> dict[str, Any]:
        return await self._outcome("force_finish")

    async def session_cancel(self) -> dict[str, Any]:
        orch = self.orchestrator
        if orch is None:
            raise NoActiveSessionError()
        state = await orch.cancel()
        self.orchestrator = None
        return {"state": state.value}

    async def _outcome(self, method: str) -> dict[str, Any]:
        orch = self.orchestrator
        if orch is None:
            raise NoActiveSessionError()
        result: StopOutcome = await getattr(orch, method)()
        done = result.state in (SessionState.DONE, SessionState.CANCELLED, SessionState.FAILED)
        if done:
            self.orchestrator = None
        return {
            "state": result.state.value,
            "completed": result.completed,
            "offline": result.offline,
            "deadline_reached": result.deadline_reached,
            "unsent_blocks": result.unsent_blocks,
        }

    async def add_marker(self, kind: str, text: str | None = None) -> dict[str, Any]:
        orch = self.orchestrator
        if orch is None:
            raise NoActiveSessionError()
        offset_ms = await orch.add_marker(kind, text)
        return {"offset_ms": offset_ms}

    async def _require_sensor(self, identifier: str | None) -> ManagedConnection:
        conns = self.devices.list_connections()
        if not conns:
            raise SensorNotFoundError(identifier or "(aucun capteur connecté)")
        if identifier is None:
            return conns[0]
        for conn in conns:
            if conn.descriptor.identifier == identifier:
                return conn
        raise SensorNotFoundError(identifier)

    async def _link_backend_device(self, conn: ManagedConnection) -> str:
        """Trouve ou crée le Device backend (P08 : lien par numéro de série).

        Échoue avec ``PreparationDeviceError`` (422, message affiché tel quel)
        quand le capteur ne permet pas d'enregistrer un Device fidèlement :

        - pas de ``serial_number`` (Device Information illisible) : le backend
          exige un numéro de série non vide — le code n'en invente pas un ;
        - pas de modèle rattachable au catalogue : P08 exige le modèle via
          ``device-models`` — le code n'en invente pas un.
        """
        from emg_agent.sessions import preparation as prep

        info = conn.info
        if info is None:
            raise PreparationDeviceError("Capteur sans informations de modèle.")

        sensor_name = conn.descriptor.name
        if info.serial_number is None:
            raise PreparationDeviceError(
                f"Le capteur « {sensor_name} » n'expose pas de numéro de série "
                "(Device Information illisible) : le Device backend n'est pas "
                "enregistré. Le numéro de série est obligatoire côté backend — "
                "vérifiez le capteur ou reconnectez un capteur dont la série est lisible."
            )
        model = await prep.resolve_device_model(self.client, info.model_code)
        if model is None:
            batch = await self.client.list_device_models(page=1, page_size=100)
            available = ", ".join(m.name or m.id for m in batch.results)
            raise PreparationDeviceError(
                f"Le modèle « {info.model_code} » du capteur « {sensor_name} » n'est pas "
                "présent dans le catalogue du backend"
                + (f" (présents : {available})" if available else "")
                + ". Ajoutez-le au catalogue du backend, puis relancez la séance."
            )
        link = await prep.link_device_by_serial(
            self.client,
            name=sensor_name,
            device_model_id=model.id,
            serial_number=info.serial_number,
        )
        return link.device.id

    # -- outbox -----------------------------------------------------------------

    async def outbox_stats(self) -> dict[str, Any]:
        stats = await self.outbox.pending_stats()
        return {
            "pending_blocks": stats.pending_blocks,
            "inflight_blocks": stats.inflight_blocks,
            "rejected_blocks": stats.rejected_blocks,
            "acked_blocks": stats.acked_blocks,
            "total_bytes": await self.outbox.size_bytes(),
            "sessions": await self.outbox.sessions_with_unsent_blocks(),
        }

    async def retry_rejected(self, session_id: str | None = None) -> int:
        """Relance les blocs rejetés en les remettant en attente (P09)."""
        return await self.outbox.release_inflight(session_id)

    # -- réglages (P12) -------------------------------------------------------------

    def settings_view(self) -> dict[str, Any]:
        """Réglages courants pour l'UI locale (P12)."""
        return {
            "api_base_url": str(self.config.api_base_url).rstrip("/"),
            "web_base_url": (
                str(self.config.web_base_url).rstrip("/") if self.config.web_base_url else None
            ),
            "block_duration_ms": self.config.block_duration_ms,
            "spool_max_mb": self.config.spool_max_mb,
            "autostart_enabled": _autostart_enabled(),
        }

    async def update_settings(
        self,
        *,
        api_base_url: str | None = None,
        web_base_url: str | None = None,
        block_duration_ms: int | None = None,
        spool_max_mb: int | None = None,
        autostart_enabled: bool | None = None,
    ) -> dict[str, Any]:
        """Met à jour et persiste les réglages (P12) ; autostart macOS (P14).

        ``block_duration_ms`` / ``spool_max_mb`` s'appliquent immédiatement
        (lis au démarrage de séance / dans la boucle de purge).
        ``api_base_url`` est seulement persisté : le client transport étant
        déjà construit, il prend effet au redémarrage du daemon.
        ``autostart_enabled`` pilote le LaunchAgent (macOS ; no-op ailleurs).
        """
        data = self.config.model_dump(mode="json")
        if api_base_url is not None:
            data["api_base_url"] = api_base_url
        if web_base_url is not None:
            data["web_base_url"] = web_base_url
        if block_duration_ms is not None:
            data["block_duration_ms"] = block_duration_ms
        if spool_max_mb is not None:
            data["spool_max_mb"] = spool_max_mb
        new_config = Settings(**data)  # validation complète (URL, bornes)
        await asyncio.to_thread(save_config, new_config)
        if autostart_enabled is not None:
            platform = get_platform()
            toggle = platform.autostart_enable if autostart_enabled else platform.autostart_disable
            await asyncio.to_thread(toggle)  # écriture plist + launchctl : pas dans la boucle
        restart_for: list[str] = []
        if api_base_url is not None and str(new_config.api_base_url) != self.base_url:
            restart_for.append("api_base_url")
        self.config = new_config
        return {"settings": self.settings_view(), "restart_required_for": restart_for}

    # -- diagnostics --------------------------------------------------------------

    async def export_diagnostics(self) -> dict[str, Any]:
        """Export sans échantillons ni jetons (confidentialité, décision 12)."""
        events = [
            {
                "kind": e.kind.value,
                "session_id": e.session_id,
                "at": e.at.isoformat(),
                "payload": e.payload,
            }
            for e in list(self.bus.history)[-200:]
        ]
        return {
            "version": _agent_version(),
            "status": await self.status(),
            "events": events,
        }

    # -- statut agrégé ------------------------------------------------------------

    async def status(self) -> dict[str, Any]:
        orch = self.orchestrator
        session: dict[str, Any] | None = None
        if orch is not None:
            ctx = orch.controller.context
            session = {
                "local_id": orch.local_id,
                "backend_session_id": orch.backend_session_id,
                "state": orch.state.value,
                "session_type": ctx.get("session_type"),
                "athlete_id": ctx.get("athlete_id"),
            }
        quality: dict[str, Any] | None = None
        if orch is not None and orch.pipeline is not None:
            report = orch.pipeline.quality
            quality = {
                "frames_received": report.frames_received,
                "samples_received": report.samples_received,
                "samples_emitted": report.samples_emitted,
                "dropped_samples": dict(report.dropped_samples_by_cause),
                "measured_frequency_hz": report.measured_frequency_hz,
            }
        outbox = await self.outbox_stats()
        self._fold_session_quality(orch)
        self.metrics.set_gauge("outbox_depth", outbox["pending_blocks"] + outbox["inflight_blocks"])
        skew = self.connection.clock_skew_ms
        if skew is not None:
            self.metrics.set_gauge("clock_skew_ms", skew)
        return {
            "connection": self.connection.state.value,
            "clock_skew_ms": skew,
            "server": {"base_url": self.base_url},
            "auth": {
                "logged_in": self.auth.pair is not None,
                "reauth_required": self.auth.reauth_required,
            },
            "update": dict(self._update_info),  # P14 : unknown/available/required + upgrade_url
            "sensors": self.sensors_list(),
            "session": session,
            "outbox": outbox,
            "quality": quality,
            "metrics": self.metrics.snapshot(),
        }

    def _fold_session_quality(self, orch: SessionOrchestrator | None) -> None:
        """Ajoute la progression de la séance courante aux compteurs du daemon."""
        if orch is None or orch.pipeline is None:
            return
        report = orch.pipeline.quality
        cur = (
            report.frames_received,
            report.blocks_produced,
            sum(report.dropped_samples_by_cause.values()),
        )
        prev = self._last_quality
        if prev is not None:
            self.metrics.inc("frames_received", max(0, cur[0] - prev[0]))
            self.metrics.inc("blocks_formatted", max(0, cur[1] - prev[1]))
            self.metrics.inc("samples_dropped", max(0, cur[2] - prev[2]))
        self._last_quality = cur

    @property
    def live_active(self) -> bool:
        """Vrai si une séance active alimente le flux « live »."""
        return self._live_queue is not None and self.orchestrator is not None

    async def live_stream(self, decimation: int = 20) -> AsyncGenerator[dict[str, Any], None]:
        """Signal décimé pour l'UI (P12) : une trame sur ``decimation``.

        S'arrête quand la séance se termine (sentinelle de fin de flux)."""
        queue = self._live_queue
        if queue is None or self.orchestrator is None:
            return
        step = max(1, decimation)
        count = 0
        while True:
            frame = await queue.get()
            if frame is None:
                return
            count += 1
            if count % step != 0:
                continue
            yield {
                "device_counter": frame.device_counter,
                "values": {k: list(v) for k, v in frame.values.items()},
            }


def _agent_version() -> str:
    from importlib.metadata import PackageNotFoundError, version

    try:
        return version("emg-agent")
    except PackageNotFoundError:
        return "0.0.0"


_ACTIVE_STATES = (
    SessionState.PREPARING,
    SessionState.READY,
    SessionState.RECORDING,
    SessionState.NEEDS_ATTENTION,
    SessionState.STOPPING,
    SessionState.FLUSHING,
    SessionState.COMPLETING,
)


class ControlError(Exception):
    """Erreur d'API locale (traduite en 4xx par la couche FastAPI)."""

    status_code: int = 400


class NoActiveSessionError(ControlError):
    status_code = 409


class SessionAlreadyActiveError(ControlError):
    status_code = 409


class SensorNotFoundError(ControlError):
    status_code = 404


class PreparationDeviceError(ControlError):
    status_code = 422
