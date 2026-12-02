"""P09 — API de contrôle locale (FastAPI, 127.0.0.1 uniquement).

Toutes les routes exigent le jeton local + un ``Host`` loopback (+ une
``Origin`` loopback si présente). Le cœur (:class:`AgentCore`) est injecté :
l'application ne contient aucune logique métier.
"""

from __future__ import annotations

import asyncio
import dataclasses
import json
import mimetypes
import os
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager, suppress
from pathlib import Path
from typing import Any

from fastapi import Depends, FastAPI, HTTPException, Query, Request, WebSocket
from fastapi.responses import FileResponse, JSONResponse, RedirectResponse, StreamingResponse
from pydantic import BaseModel, Field
from starlette.requests import HTTPConnection
from starlette.websockets import WebSocketState

from emg_agent.control import security
from emg_agent.control.core import AgentCore, ControlError
from emg_agent.sessions.events import SessionEvent
from emg_agent.sessions.orchestrator import MARKER_KINDS
from emg_agent.transport.client import BackendError
from emg_agent.ui.static import static_dir


class SessionRequest(BaseModel):
    """Corps des actions de séance (``prepare``/``start``)."""

    athlete_id: str = Field(min_length=1)
    setup_id: str | None = None
    calibration_type: str | None = None
    sensor: str | None = None


class MarkerRequest(BaseModel):
    """Corps de ``POST /v1/markers``."""

    kind: str = Field(min_length=1, max_length=64)
    text: str | None = Field(default=None, max_length=500)


class RetryRequest(BaseModel):
    """Corps de ``POST /v1/outbox/retry`` (séance optionnelle)."""

    session_id: str | None = None


class SettingsRequest(BaseModel):
    """Corps de ``PUT /v1/settings`` : mise à jour partielle (P12).

    Seuls les champs non nuls sont appliqués ; la validation complète est
    faite par :class:`~emg_agent.config.Settings` dans le cœur.
    """

    api_base_url: str | None = None
    web_base_url: str | None = None
    block_duration_ms: int | None = Field(default=None, gt=0)
    spool_max_mb: int | None = Field(default=None, gt=0)
    autostart_enabled: bool | None = None  # P14 — LaunchAgent (macOS ; no-op ailleurs)


def _media_type(path: Path) -> str:
    """Type MIME d'un asset statique (défaut : ``application/octet-stream``)."""
    guessed, _ = mimetypes.guess_type(path.name)
    return guessed or "application/octet-stream"


def _dev_mode_enabled() -> bool:
    """Mode développement (P17) : ``/ui/`` n'est servi qu'en dev navigateur.

    Dans la coque Tauri (mode produit, P17), la UI est embarquée dans la
    fenêtre native et le daemon ne sert JAMAIS ``/ui/``. Le flag est lus à
    chaque requête (env var ``EMGAGENT_DEV_MODE``) : ``emg-agent app`` et le
    chemin navigateur développement l'activent explicitement.
    """
    return os.environ.get("EMGAGENT_DEV_MODE", "").strip().lower() in {"1", "true", "yes", "on"}


def create_app(core: AgentCore, *, token: str | None = None) -> FastAPI:
    """Fabrique l'application de contrôle pour le cœur donné.

    :param token: jeton attendu ; par défaut lu/créé dans le dossier de données.
    """
    expected_token = token if token is not None else security.load_or_create_token()

    @asynccontextmanager
    async def lifespan(_: FastAPI) -> AsyncIterator[None]:
        """Cycle de vie du cœur : démarré à l'écoute, arrêté au terme (uvicorn/tests)."""
        await core.start()
        try:
            yield
        finally:
            await core.shutdown()

    async def require_control(request: HTTPConnection) -> None:
        """Barrières sécurité (Host, Origin, jeton) — ordre du module ``security``.

        ``HTTPConnection`` est la classe de base de ``Request`` et ``WebSocket`` :
        FastAPI l'injecte dans les deux scopes. Les routes WebSocket font leurs
        propres contrôles (fermeture 4401/4403) ; une ``HTTPException`` y serait
        illégale, d'où le retour anticipé.
        """
        if request.scope["type"] == "websocket":
            return
        if not security.host_allowed(request.headers.get("host")):
            raise HTTPException(status_code=403, detail="Host non autorisé")
        # P12 — UI embarquée : la page et son amorçage (/ui/config) sont servis
        # en loopback sans jeton ; sans en-têtes CORS, aucun site tiers ne peut
        # lire ces réponses (le navigateur bloque la lecture cross-origin).
        # P17 — dev-only : en production (coque Tauri), /ui/ n'existe pas.
        if request.url.path == "/ui" or request.url.path.startswith("/ui/"):
            if not _dev_mode_enabled():
                raise HTTPException(
                    status_code=404,
                    detail="UI locale indisponible hors du mode développement (P17).",
                )
            return
        if not security.origin_allowed(request.headers.get("origin")):
            raise HTTPException(status_code=403, detail="Origin non autorisée")
        provided = security.bearer_from_header(request.headers.get("authorization"))
        if not security.verify_token(provided, expected_token):
            raise HTTPException(status_code=401, detail="Jeton manquant ou invalide")

    app = FastAPI(
        title="emg-agent — API de contrôle locale",
        version="0.9.0",
        lifespan=lifespan,
        dependencies=[Depends(require_control)],
    )

    @app.exception_handler(ControlError)
    async def _control_error(_: Request, exc: ControlError) -> JSONResponse:
        return JSONResponse(status_code=exc.status_code, content={"detail": str(exc)})

    @app.exception_handler(BackendError)
    async def _backend_error(_: Request, exc: BackendError) -> JSONResponse:
        return JSONResponse(status_code=502, content={"detail": str(exc)})

    # -- statut & diagnostics ---------------------------------------------------

    @app.get("/v1/status")
    async def status() -> dict[str, Any]:
        return await core.status()

    @app.get("/v1/diagnostics/export")
    async def diagnostics_export() -> dict[str, Any]:
        return await core.export_diagnostics()

    # -- événements ---------------------------------------------------------------

    def _event_payload(event: SessionEvent) -> dict[str, Any]:
        return {
            "kind": event.kind.value,
            "session_id": event.session_id,
            "at": event.at.isoformat(),
            "payload": event.payload,
        }

    @app.get("/v1/events")
    async def events(request: Request) -> StreamingResponse:
        """Flux SSE des événements de séance (historique absent : temps réel)."""
        queue = core.bus.subscribe()

        async def generate() -> AsyncIterator[str]:
            try:
                yield "retry: 3000\n\n"
                while True:
                    if await request.is_disconnected():
                        break
                    try:
                        event = await asyncio.wait_for(queue.get(), timeout=1.0)
                    except TimeoutError:
                        yield ": heartbeat\n\n"  # keep-alive (proxies, clients)
                        continue
                    data = json.dumps(_event_payload(event), ensure_ascii=False, default=str)
                    yield f"data: {data}\n\n"
            finally:
                core.bus.unsubscribe(queue)

        return StreamingResponse(generate(), media_type="text/event-stream")

    @app.websocket("/v1/events/ws")
    async def events_ws(websocket: WebSocket) -> None:
        """Même flux en WebSocket (l'UI embarquée P12 utilisera l'un ou l'autre)."""
        if not security.host_allowed(websocket.headers.get("host")):
            await websocket.close(code=4403)
            return
        if not security.origin_allowed(websocket.headers.get("origin")):
            await websocket.close(code=4403)
            return
        provided = (
            security.bearer_from_header(websocket.headers.get("authorization"))
            or websocket.query_params.get("token")  # WS navigateur : pas d'en-têtes possibles
        )
        if not security.verify_token(provided, expected_token):
            await websocket.close(code=4401)
            return
        await websocket.accept()
        queue = core.bus.subscribe()
        try:
            while True:
                event = await queue.get()
                await websocket.send_text(
                    json.dumps(_event_payload(event), ensure_ascii=False, default=str)
                )
        finally:
            core.bus.unsubscribe(queue)

    # -- authentification ---------------------------------------------------------

    @app.post("/v1/auth/login")
    async def auth_login() -> dict[str, Any]:
        return dataclasses.asdict(await core.start_login())

    @app.get("/v1/auth/login")
    async def auth_login_status() -> dict[str, Any]:
        return dataclasses.asdict(core.login_status())

    @app.post("/v1/auth/login/cancel")
    async def auth_login_cancel() -> dict[str, Any]:
        return dataclasses.asdict(await core.cancel_login())

    @app.post("/v1/auth/logout")
    async def auth_logout() -> dict[str, Any]:
        await core.logout()
        return {"logged_in": False}

    @app.get("/v1/auth/whoami")
    async def whoami() -> dict[str, Any]:
        if core.auth.pair is None:
            return {"logged_in": False}
        try:
            profile = await core.client.me()
        except BackendError:
            return {"logged_in": True, "profile": None}
        return {"logged_in": True, "profile": profile.model_dump(mode="json")}

    # -- capteurs -----------------------------------------------------------------

    @app.post("/v1/sensors/scan")
    async def sensors_scan() -> dict[str, Any]:
        return {"sensors": await core.scan_sensors()}

    @app.get("/v1/sensors")
    async def sensors_list() -> dict[str, Any]:
        return {"sensors": core.sensors_list()}

    @app.post("/v1/sensors/{identifier}/connect")
    async def sensors_connect(identifier: str) -> dict[str, Any]:
        return await core.connect_sensor(identifier)

    @app.post("/v1/sensors/{identifier}/disconnect")
    async def sensors_disconnect(identifier: str) -> dict[str, Any]:
        await core.disconnect_sensor(identifier)
        return {"identifier": identifier, "connected": False}

    # -- catalogue backend ----------------------------------------------------------

    @app.get("/v1/athletes")
    async def athletes() -> dict[str, Any]:
        return {"athletes": await core.list_athletes()}

    @app.get("/v1/setups")
    async def setups() -> dict[str, Any]:
        return {"setups": await core.list_setups()}

    # -- séance ---------------------------------------------------------------------

    @app.post("/v1/session/prepare")
    async def session_prepare(body: SessionRequest) -> dict[str, Any]:
        return await core.prepare_session(
            athlete_id=body.athlete_id,
            setup_id=body.setup_id,
            calibration_type=body.calibration_type,
            sensor_identifier=body.sensor,
        )

    @app.post("/v1/session/preflight")
    async def session_preflight() -> dict[str, Any]:
        return {"checks": await core.session_preflight()}

    @app.post("/v1/session/start")
    async def session_start(body: SessionRequest) -> dict[str, Any]:
        return await core.session_start(
            athlete_id=body.athlete_id,
            setup_id=body.setup_id,
            calibration_type=body.calibration_type,
            sensor_identifier=body.sensor,
        )

    @app.post("/v1/session/stop")
    async def session_stop() -> dict[str, Any]:
        return await core.session_stop()

    @app.post("/v1/session/cancel")
    async def session_cancel() -> dict[str, Any]:
        return await core.session_cancel()

    @app.post("/v1/session/resume")
    async def session_resume() -> dict[str, Any]:
        return await core.session_resume()

    @app.post("/v1/session/force-finish")
    async def session_force_finish() -> dict[str, Any]:
        return await core.session_force_finish()

    @app.post("/v1/markers")
    async def markers_add(body: MarkerRequest) -> dict[str, Any]:
        if body.kind not in MARKER_KINDS:
            raise ControlError(
                f"Type de marqueur inconnu : {body.kind} (valides : {', '.join(MARKER_KINDS)})"
            )
        return await core.add_marker(body.kind, body.text)

    @app.get("/v1/markers/kinds")
    async def markers_kinds() -> dict[str, Any]:
        """Types de marqueurs valides (P12 — l'UI ne duplique pas la liste)."""
        return {"kinds": list(MARKER_KINDS)}

    # -- outbox -----------------------------------------------------------------------

    @app.get("/v1/outbox")
    async def outbox_stats() -> dict[str, Any]:
        return await core.outbox_stats()

    @app.post("/v1/outbox/retry")
    async def outbox_retry(body: RetryRequest) -> dict[str, Any]:
        count = await core.retry_rejected(body.session_id)
        return {"released": count}

    # -- réglages (P12) ---------------------------------------------------------------

    @app.get("/v1/settings")
    async def settings_get() -> dict[str, Any]:
        return core.settings_view()

    @app.put("/v1/settings")
    async def settings_put(body: SettingsRequest) -> dict[str, Any]:
        return await core.update_settings(
            api_base_url=body.api_base_url,
            web_base_url=body.web_base_url,
            block_duration_ms=body.block_duration_ms,
            spool_max_mb=body.spool_max_mb,
            autostart_enabled=body.autostart_enabled,
        )

    # -- UI locale (P12) -----------------------------------------------------------------

    @app.get("/ui", include_in_schema=False)
    async def ui_root() -> RedirectResponse:
        """Racine de l'UI embarquée : redirige vers ``/ui/`` (index.html)."""
        return RedirectResponse(url="/ui/", status_code=307)

    @app.get("/ui/config")
    async def ui_config() -> dict[str, Any]:
        """Amorçage de l'UI embarquée : jeton local.

        Pas d'en-tête Bearer requis — la page n'a pas encore de jeton. La
        barrière Host loopback suffit : sans CORS, aucun site tiers ne peut
        lire cette réponse (le navigateur bloque la lecture cross-origin).
        """
        return {"token": expected_token}

    @app.get("/ui/{path:path}", response_model=None)
    async def ui_static(path: str) -> FileResponse | JSONResponse:
        """Sert l'UI statique embarquée (buildée par ``make build-ui``)."""
        base = static_dir()
        if base is None:
            return JSONResponse(
                status_code=404,
                content={"detail": "UI locale non construite — exécutez `make build-ui`."},
            )
        target = (base / path).resolve() if path else base / "index.html"
        if not target.is_relative_to(base) or not target.is_file():
            # SPA : chemin sans extension inconnu → index.html ; sinon 404.
            if path and "." not in Path(path).name:
                target = base / "index.html"
            else:
                return JSONResponse(status_code=404, content={"detail": "Fichier introuvable."})
        return FileResponse(target, media_type=_media_type(target))

    # -- live --------------------------------------------------------------------------

    @app.websocket("/v1/live")
    async def live_ws(
        websocket: WebSocket,
        decimation: int = Query(default=20, ge=1, le=10_000),
    ) -> None:
        """Signal décimé (WebSocket) pour l'UI ; refus si aucune séance active."""
        if not security.host_allowed(websocket.headers.get("host")):
            await websocket.close(code=4403)
            return
        if not security.origin_allowed(websocket.headers.get("origin")):
            await websocket.close(code=4403)
            return
        provided = (
            security.bearer_from_header(websocket.headers.get("authorization"))
            or websocket.query_params.get("token")  # WS navigateur : pas d'en-têtes possibles
        )
        if not security.verify_token(provided, expected_token):
            await websocket.close(code=4401)
            return
        if not core.live_active:
            # Refus avant accept : aucune séance active pour alimenter le flux.
            await websocket.close(code=4404, reason="aucune séance active")
            return
        await websocket.accept()
        stream = core.live_stream(decimation=decimation)
        try:
            async for chunk in stream:
                try:
                    await websocket.send_text(json.dumps(chunk, ensure_ascii=False, default=str))
                except RuntimeError:
                    break  # socket fermé côté client
        finally:
            await stream.aclose()
            if websocket.application_state == WebSocketState.CONNECTED:
                with suppress(RuntimeError):
                    await websocket.close(code=1000)

    return app
