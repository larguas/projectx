//! API de contrôle locale (P09) : HTTP sur 127.0.0.1, jeton ``0600`` + Host
//! loopback (+ Origin loopback / tauri), aucun CORS.
//!
//! Miroir exact de ``emg_agent.control.api`` (FastAPI) : mêmes routes, mêmes
//! formes de JSON, mêmes codes d'erreur (``{"detail": msg}``).
use std::convert::Infallible;
use std::path::PathBuf;
use std::sync::Arc;

use axum::extract::ws::{CloseFrame, Message, WebSocketUpgrade};
use axum::extract::{Query, Request, State};
use axum::http::{header, HeaderMap, StatusCode};
use axum::middleware;
use axum::response::{IntoResponse, Json, Response};
use axum::routing::{get, post};
use axum::Router;
use futures::{stream, StreamExt};
use serde::Deserialize;
use tokio::sync::broadcast;

use crate::core::AgentCore;
use crate::error::BackendError;
use crate::paths;
use crate::types::MARKER_KINDS;

#[derive(Clone)]
pub struct AppState {
    pub core: Arc<AgentCore>,
    pub token: String,
    pub dev_mode: bool,
}

pub fn router(state: Arc<AppState>) -> Router {
    Router::new()
        .route("/v1/status", get(status))
        .route("/v1/diagnostics/export", get(diagnostics_export))
        .route("/v1/events", get(events_sse))
        .route("/v1/events/ws", get(events_ws))
        .route("/v1/auth/login", post(auth_login_post).get(auth_login_get))
        .route("/v1/auth/login/cancel", post(auth_login_cancel))
        .route("/v1/auth/logout", post(auth_logout))
        .route("/v1/auth/whoami", get(auth_whoami))
        .route("/v1/sensors/scan", post(sensors_scan))
        .route("/v1/sensors", get(sensors_list))
        .route("/v1/sensors/{id}/connect", post(sensors_connect))
        .route("/v1/sensors/{id}/disconnect", post(sensors_disconnect))
        .route("/v1/athletes", get(athletes))
        .route("/v1/setups", get(setups))
        .route("/v1/session/prepare", post(session_prepare))
        .route("/v1/session/preflight", post(session_preflight))
        .route("/v1/session/start", post(session_start))
        .route("/v1/session/stop", post(session_stop))
        .route("/v1/session/cancel", post(session_cancel))
        .route("/v1/session/resume", post(session_resume))
        .route("/v1/session/force-finish", post(session_force_finish))
        .route("/v1/markers", post(markers_add))
        .route("/v1/markers/kinds", get(markers_kinds))
        .route("/v1/outbox", get(outbox_stats))
        .route("/v1/outbox/retry", post(outbox_retry))
        .route("/v1/settings", get(settings_get).put(settings_put))
        .route("/ui", get(ui_root))
        .route("/ui/", get(ui_root))
        .route("/ui/config", get(ui_config))
        .route("/ui/{*path}", get(ui_static))
        .route("/v1/live", get(live_ws))
        .with_state(state.clone())
        .layer(middleware::from_fn_with_state(state, require_control))
}

// -- sécurité ─────────────────────────────────────────────────────────────────

const ALLOWED_HOSTS: [&str; 3] = ["127.0.0.1", "localhost", "::1"];
const TAURI_ORIGIN: &str = "tauri://localhost";

fn split_host_port(value: &str) -> (String, Option<u16>) {
    let v = value.trim();
    if let Some(rest) = v.strip_prefix('[') {
        if let Some(close) = rest.find(']') {
            let host = &rest[..close];
            let tail = &rest[close + 1..];
            let port = tail.strip_prefix(':').and_then(|p| p.parse::<u16>().ok());
            return (host.to_lowercase(), port);
        }
        return (v.to_lowercase(), None);
    }
    if let Some((host, port)) = v.rsplit_once(':') {
        let port = port.parse::<u16>().ok();
        return (host.to_lowercase(), port);
    }
    (v.to_lowercase(), None)
}

fn host_allowed(host_header: Option<&str>) -> bool {
    let Some(h) = host_header else { return false };
    let (host, _) = split_host_port(h);
    ALLOWED_HOSTS.contains(&host.as_str())
}

fn origin_allowed(origin_header: Option<&str>) -> bool {
    let Some(o) = origin_header else { return true }; // non navigateur (CLI)
    let value = o.trim();
    if value.is_empty() || value.eq_ignore_ascii_case("null") {
        return false;
    }
    if value.eq_ignore_ascii_case(TAURI_ORIGIN) {
        return true;
    }
    let Some(scheme_end) = value.find("://") else { return false };
    let scheme = &value[..scheme_end];
    if scheme.to_lowercase() != "http" {
        return false;
    }
    let rest = &value[scheme_end + 3..];
    let host_end = rest.find(['/', '?', '#']).unwrap_or(rest.len());
    let host = &rest[..host_end];
    let (host, _) = split_host_port(host);
    ALLOWED_HOSTS.contains(&host.as_str())
}

fn bearer_token(value: Option<&str>) -> Option<String> {
    let v = value?;
    let (scheme, token) = v.split_once(' ')?;
    if scheme.trim().to_lowercase() != "bearer" {
        return None;
    }
    let token = token.trim();
    if token.is_empty() {
        None
    } else {
        Some(token.to_string())
    }
}

/// Comparaison en temps constant (longueur exigée).
fn token_matches(provided: &str, expected: &str) -> bool {
    if provided.len() != expected.len() {
        return false;
    }
    let mut diff = 0u8;
    for (a, b) in provided.as_bytes().iter().zip(expected.as_bytes()) {
        diff |= a ^ b;
    }
    diff == 0
}

/// Middleware de barrières (Host, Origin, jeton) — miroir de `security.py`.
async fn require_control(
    State(state): State<Arc<AppState>>,
    req: Request,
    next: middleware::Next,
) -> Response {
    let path = req.uri().path().to_string();

    // Routes WebSocket : contrôle interne (codes de fermeture dédiés).
    if path == "/v1/events/ws" || path == "/v1/live" {
        return next.run(req).await;
    }

    // Host.
    let host = req.headers().get(header::HOST).and_then(|v| v.to_str().ok());
    if !host_allowed(host) {
        return (StatusCode::FORBIDDEN, Json(serde_json::json!({"detail": "Host non autorisé"}))).into_response();
    }

    // /ui/* : dev-only, servi en loopback sans jeton.
    if path == "/ui" || path.starts_with("/ui/") {
        if !state.dev_mode {
            return (StatusCode::NOT_FOUND, Json(serde_json::json!({"detail": "UI locale indisponible hors du mode développement (P17)."}))).into_response();
        }
        return next.run(req).await;
    }

    // Origin.
    let origin = req.headers().get(header::ORIGIN).and_then(|v| v.to_str().ok());
    if !origin_allowed(origin) {
        return (StatusCode::FORBIDDEN, Json(serde_json::json!({"detail": "Origin non autorisée"}))).into_response();
    }

    // Jeton.
    let provided = req
        .headers()
        .get(header::AUTHORIZATION)
        .and_then(|v| v.to_str().ok())
        .and_then(|v| bearer_token(Some(v)));
    let provided = provided.unwrap_or_default();
    if !token_matches(&provided, &state.token) {
        return (StatusCode::UNAUTHORIZED, Json(serde_json::json!({"detail": "Jeton manquant ou invalide"}))).into_response();
    }

    next.run(req).await
}

// -- réponse d'erreur ─────────────────────────────────────────────────────────

fn detail_response(status: StatusCode, msg: impl Into<String>) -> Response {
    (status, Json(serde_json::json!({"detail": msg.into()}))).into_response()
}

fn control_error_response(err: crate::error::ControlError) -> Response {
    detail_response(StatusCode::from_u16(err.status()).unwrap_or(StatusCode::BAD_REQUEST), err.to_string())
}

fn backend_error_response(err: BackendError) -> Response {
    detail_response(StatusCode::BAD_GATEWAY, err.user_message())
}

// -- payloads ─────────────────────────────────────────────────────────────────

#[derive(Debug, Deserialize)]
pub struct SessionRequest {
    pub athlete_id: String,
    pub setup_id: Option<String>,
    pub calibration_type: Option<String>,
    pub sensor: Option<String>,
}

#[derive(Debug, Deserialize)]
pub struct MarkerRequest {
    pub kind: String,
    pub text: Option<String>,
}

#[derive(Debug, Deserialize)]
pub struct RetryRequest {
    pub session_id: Option<String>,
}

#[derive(Debug, Deserialize)]
pub struct SettingsRequest {
    pub api_base_url: Option<String>,
    pub web_base_url: Option<String>,
    pub block_duration_ms: Option<u64>,
    pub spool_max_mb: Option<u64>,
    pub autostart_enabled: Option<bool>,
}

// -- statut & diagnostics ─────────────────────────────────────────────────────

async fn status(State(state): State<Arc<AppState>>) -> Json<serde_json::Value> {
    Json(state.core.status().await)
}

async fn diagnostics_export(State(state): State<Arc<AppState>>) -> Json<serde_json::Value> {
    Json(state.core.export_diagnostics().await)
}

// -- événements SSE ───────────────────────────────────────────────────────────

async fn events_sse(State(state): State<Arc<AppState>>) -> Response {
    let queue = state.core.bus.subscribe();
    // Miroir exact de FastAPI : un `retry: 3000` initial, puis un heartbeat
    // `: heartbeat` toutes les secondes.
    let initial = futures::stream::once(async {
        Ok::<_, Infallible>("retry: 3000\n\n".to_string())
    });
    let rest = stream::unfold(queue, move |mut q| async move {
        loop {
            match tokio::time::timeout(std::time::Duration::from_secs(1), q.recv()).await {
                Ok(Ok(ev)) => {
                    let data = serde_json::to_string(&ev.to_json()).unwrap_or_else(|_| "{}".to_string());
                    return Some((Ok::<_, Infallible>(format!("data: {data}\n\n")), q));
                }
                Ok(Err(broadcast::error::RecvError::Lagged(_))) => continue,
                Ok(Err(broadcast::error::RecvError::Closed)) => return None,
                Err(_) => {
                    return Some((Ok::<_, Infallible>(": heartbeat\n\n".to_string()), q));
                }
            }
        }
    });
    let stream = initial.chain(rest);
    Response::builder()
        .status(StatusCode::OK)
        .header(header::CONTENT_TYPE, "text/event-stream")
        .header(header::CACHE_CONTROL, "no-cache")
        .header(header::CONNECTION, "keep-alive")
        .body(axum::body::Body::from_stream(stream))
        .unwrap()
}

// -- authentification ─────────────────────────────────────────────────────────

fn login_json(login: &crate::types::LoginState) -> serde_json::Value {
    serde_json::json!({
        "phase": login.phase,
        "user_code": login.user_code,
        "verification_uri": login.verification_uri,
        "error": login.error,
    })
}

async fn auth_login_post(State(state): State<Arc<AppState>>) -> Json<serde_json::Value> {
    Json(login_json(&state.core.start_login().await))
}

async fn auth_login_get(State(state): State<Arc<AppState>>) -> Json<serde_json::Value> {
    Json(login_json(&state.core.login_status()))
}

async fn auth_login_cancel(State(state): State<Arc<AppState>>) -> Json<serde_json::Value> {
    Json(login_json(&state.core.cancel_login().await))
}

async fn auth_logout(State(state): State<Arc<AppState>>) -> Response {
    match state.core.logout().await {
        Ok(()) => Json(serde_json::json!({"logged_in": false})).into_response(),
        Err(e) => control_error_response(e),
    }
}

async fn auth_whoami(State(state): State<Arc<AppState>>) -> Json<serde_json::Value> {
    let (logged_in, profile) = state.core.whoami().await;
    if !logged_in {
        return Json(serde_json::json!({"logged_in": false}));
    }
    Json(serde_json::json!({"logged_in": true, "profile": profile}))
}

// -- capteurs ─────────────────────────────────────────────────────────────────

async fn sensors_scan(State(state): State<Arc<AppState>>) -> Response {
    match state.core.scan_sensors().await {
        Ok(v) => Json(serde_json::json!({"sensors": v})).into_response(),
        Err(e) => control_error_response(e),
    }
}

async fn sensors_list(State(state): State<Arc<AppState>>) -> Json<serde_json::Value> {
    Json(serde_json::json!({"sensors": state.core.sensors_list()}))
}

async fn sensors_connect(
    State(state): State<Arc<AppState>>,
    axum::extract::Path(id): axum::extract::Path<String>,
) -> Response {
    match state.core.connect_sensor(&id).await {
        Ok(v) => Json(v).into_response(),
        Err(e) => control_error_response(e),
    }
}

async fn sensors_disconnect(
    State(state): State<Arc<AppState>>,
    axum::extract::Path(id): axum::extract::Path<String>,
) -> Response {
    match state.core.disconnect_sensor(&id).await {
        Ok(()) => Json(serde_json::json!({"identifier": id, "connected": false})).into_response(),
        Err(e) => control_error_response(e),
    }
}

// -- catalogue backend ─────────────────────────────────────────────────────────

async fn athletes(State(state): State<Arc<AppState>>) -> Response {
    match state.core.list_athletes().await {
        Ok(v) => Json(serde_json::json!({"athletes": v})).into_response(),
        Err(e) => backend_error_response(e),
    }
}

async fn setups(State(state): State<Arc<AppState>>) -> Response {
    match state.core.list_setups().await {
        Ok(v) => Json(serde_json::json!({"setups": v})).into_response(),
        Err(e) => backend_error_response(e),
    }
}

// -- séance ───────────────────────────────────────────────────────────────────

async fn session_prepare(
    State(state): State<Arc<AppState>>,
    axum::extract::Json(body): axum::extract::Json<SessionRequest>,
) -> Response {
    match state
        .core
        .prepare_session(
            &body.athlete_id,
            body.setup_id.as_deref(),
            body.calibration_type.as_deref(),
            body.sensor.as_deref(),
        )
        .await
    {
        Ok(v) => Json(v).into_response(),
        Err(e) => control_error_response(e),
    }
}

async fn session_preflight(State(state): State<Arc<AppState>>) -> Json<serde_json::Value> {
    Json(serde_json::json!({"checks": state.core.session_preflight().await}))
}

async fn session_start(
    State(state): State<Arc<AppState>>,
    axum::extract::Json(body): axum::extract::Json<SessionRequest>,
) -> Response {
    match state
        .core
        .session_start(
            &body.athlete_id,
            body.setup_id.as_deref(),
            body.calibration_type.as_deref(),
            body.sensor.as_deref(),
        )
        .await
    {
        Ok(v) => Json(v).into_response(),
        Err(e) => control_error_response(e),
    }
}

async fn session_stop(State(state): State<Arc<AppState>>) -> Response {
    match state.core.session_stop().await {
        Ok(v) => Json(v).into_response(),
        Err(e) => control_error_response(e),
    }
}

async fn session_cancel(State(state): State<Arc<AppState>>) -> Response {
    match state.core.session_cancel().await {
        Ok(v) => Json(v).into_response(),
        Err(e) => control_error_response(e),
    }
}

async fn session_resume(State(state): State<Arc<AppState>>) -> Response {
    match state.core.session_resume().await {
        Ok(v) => Json(v).into_response(),
        Err(e) => control_error_response(e),
    }
}

async fn session_force_finish(State(state): State<Arc<AppState>>) -> Response {
    match state.core.session_force_finish().await {
        Ok(v) => Json(v).into_response(),
        Err(e) => control_error_response(e),
    }
}

// -- marqueurs ─────────────────────────────────────────────────────────────────

async fn markers_add(
    State(state): State<Arc<AppState>>,
    axum::extract::Json(body): axum::extract::Json<MarkerRequest>,
) -> Response {
    if !MARKER_KINDS.contains(&body.kind.as_str()) {
        return detail_response(
            StatusCode::BAD_REQUEST,
            format!("Type de marqueur inconnu : {} (valides : {})", body.kind, MARKER_KINDS.join(", ")),
        );
    }
    match state.core.add_marker(&body.kind, body.text.as_deref()).await {
        Ok(v) => Json(v).into_response(),
        Err(e) => control_error_response(e),
    }
}

async fn markers_kinds() -> Json<serde_json::Value> {
    Json(serde_json::json!({"kinds": MARKER_KINDS}))
}

// -- outbox ───────────────────────────────────────────────────────────────────

async fn outbox_stats(State(state): State<Arc<AppState>>) -> Json<serde_json::Value> {
    Json(state.core.outbox_stats())
}

async fn outbox_retry(
    State(state): State<Arc<AppState>>,
    axum::extract::Json(body): axum::extract::Json<RetryRequest>,
) -> Response {
    match state.core.retry_rejected(body.session_id.as_deref()) {
        Ok(n) => Json(serde_json::json!({"released": n})).into_response(),
        Err(e) => control_error_response(e),
    }
}

// -- réglages ─────────────────────────────────────────────────────────────────

async fn settings_get(State(state): State<Arc<AppState>>) -> Json<serde_json::Value> {
    Json(state.core.settings_view())
}

async fn settings_put(
    State(state): State<Arc<AppState>>,
    axum::extract::Json(body): axum::extract::Json<SettingsRequest>,
) -> Response {
    match state.core.update_settings(
        body.api_base_url.as_deref(),
        body.web_base_url.as_deref(),
        body.block_duration_ms,
        body.spool_max_mb,
        body.autostart_enabled,
    ) {
        Ok(v) => Json(v).into_response(),
        Err(e) => control_error_response(e),
    }
}

// -- UI locale (dev uniquement) ───────────────────────────────────────────────

async fn ui_root() -> Response {
    // Sert index.html (dev) — le wildcard /ui/{*path} ne matche pas « /ui/ » (path vide).
    let Some(base) = paths::static_dir() else {
        return detail_response(StatusCode::NOT_FOUND, "UI locale non construite — exécutez `make build-ui`.");
    };
    let index = base.join("index.html");
    if !index.is_file() {
        return detail_response(StatusCode::NOT_FOUND, "Fichier introuvable.");
    }
    serve_file(index)
}

async fn ui_config(State(state): State<Arc<AppState>>) -> Json<serde_json::Value> {
    Json(serde_json::json!({"token": state.token}))
}

fn mime_for(path: &std::path::Path) -> &'static str {
    match path.extension().and_then(|e| e.to_str()) {
        Some("html") => "text/html; charset=utf-8",
        Some("css") => "text/css; charset=utf-8",
        Some("js") | Some("mjs") => "text/javascript; charset=utf-8",
        Some("json") | Some("map") => "application/json; charset=utf-8",
        Some("svg") => "image/svg+xml",
        Some("png") => "image/png",
        Some("ico") => "image/x-icon",
        Some("woff2") => "font/woff2",
        Some("txt") => "text/plain; charset=utf-8",
        _ => "application/octet-stream",
    }
}

fn serve_file(path: PathBuf) -> Response {
    let mime = mime_for(&path);
    match std::fs::read(&path) {
        Ok(bytes) => Response::builder()
            .status(StatusCode::OK)
            .header(header::CONTENT_TYPE, mime)
            .header(header::CACHE_CONTROL, "no-store")
            .body(axum::body::Body::from(bytes))
            .unwrap(),
        Err(_) => detail_response(StatusCode::NOT_FOUND, "Fichier introuvable."),
    }
}

async fn ui_static(
    State(_state): State<Arc<AppState>>,
    axum::extract::Path(path): axum::extract::Path<String>,
) -> Response {
    let Some(base) = paths::static_dir() else {
        return detail_response(StatusCode::NOT_FOUND, "UI locale non construite — exécutez `make build-ui`.");
    };
    // Normalisation : le wildcard axum capture « / » pour « /ui/ » — trim des
    // slashes pour éviter que `PathBuf::join` avec une chaîne absolue écrase `base`.
    let trimmed = path.trim_start_matches('/').to_string();
    let target = if trimmed.is_empty() {
        base.join("index.html")
    } else {
        let candidate = base.join(&trimmed);
        let resolved = candidate.canonicalize().unwrap_or_else(|_| base.join("index.html"));
        if !resolved.starts_with(&base) {
            return detail_response(StatusCode::NOT_FOUND, "Fichier introuvable.");
        }
        resolved
    };
    if !target.is_file() {
        // SPA : chemin sans extension inconnu → index.html ; sinon 404.
        let name = PathBuf::from(&trimmed);
        let has_ext = name.extension().is_some();
        let looks_spa = !trimmed.is_empty() && !has_ext;
        if looks_spa {
            let index = base.join("index.html");
            if index.is_file() {
                return serve_file(index);
            }
        }
        return detail_response(StatusCode::NOT_FOUND, "Fichier introuvable.");
    }
    serve_file(target)
}

// -- événements WS ─────────────────────────────────────────────────────────────

async fn events_ws(
    State(state): State<Arc<AppState>>,
    headers: HeaderMap,
    Query(params): Query<std::collections::HashMap<String, String>>,
    ws: WebSocketUpgrade,
) -> Response {
    let token = params.get("token").cloned().unwrap_or_default();
    let host = headers.get(header::HOST).and_then(|v| v.to_str().ok());
    let origin = headers.get(header::ORIGIN).and_then(|v| v.to_str().ok());
    let provided = bearer_token(headers.get(header::AUTHORIZATION).and_then(|v| v.to_str().ok()))
        .unwrap_or(token);
    // Barrières : Host/Origin → fermeture 4403.
    if !host_allowed(host) || !origin_allowed(origin) {
        return ws.on_upgrade(|mut socket| async move {
            let _ = socket.send(Message::Close(Some(CloseFrame { code: 4403, reason: "Host ou Origin non autorisés".into() }))).await;
        });
    }
    if !token_matches(&provided, &state.token) {
        return ws.on_upgrade(|mut socket| async move {
            let _ = socket.send(Message::Close(Some(CloseFrame { code: 4401, reason: "jeton manquant ou invalide".into() }))).await;
        });
    }
    let state2 = state.clone();
    ws.on_upgrade(move |mut socket| async move {
        let mut queue = state2.core.bus.subscribe();
        loop {
            match queue.recv().await {
                Ok(event) => {
                    let payload = serde_json::to_string(&event.to_json()).unwrap_or_else(|_| "{}".to_string());
                    if socket.send(Message::Text(payload.into())).await.is_err() {
                        break;
                    }
                }
                Err(broadcast::error::RecvError::Lagged(_)) => continue,
                Err(broadcast::error::RecvError::Closed) => break,
            }
        }
    })
}

// -- live WS ───────────────────────────────────────────────────────────────────

async fn live_ws(
    State(state): State<Arc<AppState>>,
    headers: HeaderMap,
    Query(params): Query<std::collections::HashMap<String, String>>,
    ws: WebSocketUpgrade,
) -> Response {
    let host = headers.get(header::HOST).and_then(|v| v.to_str().ok());
    let origin = headers.get(header::ORIGIN).and_then(|v| v.to_str().ok());
    let decimation: u32 = params
        .get("decimation")
        .and_then(|d| d.parse().ok())
        .unwrap_or(20)
        .clamp(1, 10_000);
    let query_token = params.get("token").cloned().unwrap_or_default();
    let provided = bearer_token(headers.get(header::AUTHORIZATION).and_then(|v| v.to_str().ok()))
        .unwrap_or(query_token);

    // Barrières : Host/Origin → fermeture 4403.
    if !host_allowed(host) || !origin_allowed(origin) {
        return ws.on_upgrade(|mut socket| async move {
            let _ = socket.send(Message::Close(Some(CloseFrame { code: 4403, reason: "Host ou Origin non autorisés".into() }))).await;
        });
    }
    // Jeton → fermeture 4401.
    if !token_matches(&provided, &state.token) {
        return ws.on_upgrade(|mut socket| async move {
            let _ = socket.send(Message::Close(Some(CloseFrame { code: 4401, reason: "jeton manquant ou invalide".into() }))).await;
        });
    }
    // Séance active → fermeture 4404.
    if !state.core.live_active() {
        return ws.on_upgrade(|mut socket| async move {
            let _ = socket.send(Message::Close(Some(CloseFrame { code: 4404, reason: "aucune séance active".into() }))).await;
        });
    }
    let Some(mut live) = state.core.live_subscribe() else {
        return ws.on_upgrade(|mut socket| async move {
            let _ = socket.send(Message::Close(Some(CloseFrame { code: 4404, reason: "aucune séance active".into() }))).await;
        });
    };
    ws.on_upgrade(move |mut socket| async move {
        let mut count = 0u64;
        loop {
            match live.recv().await {
                Ok(Some(frame)) => {
                    count += 1;
                    if count % decimation.max(1) as u64 != 0 {
                        continue;
                    }
                    let chunk = serde_json::json!({
                        "device_counter": frame.device_counter,
                        "values": frame.values,
                    });
                    if socket
                        .send(Message::Text(serde_json::to_string(&chunk).unwrap_or_else(|_| "{}".to_string()).into()))
                        .await
                        .is_err()
                    {
                        break;
                    }
                }
                Ok(None) => break,
                Err(broadcast::error::RecvError::Lagged(_)) => continue,
                Err(broadcast::error::RecvError::Closed) => break,
            }
        }
        let _ = socket.send(Message::Close(None)).await;
    })
}
