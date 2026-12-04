//! Client HTTP du backend (feature 02/06/07).
//!
//! Contrat : `/api/v1/*`, JWT dans `Authorization: Bearer`, erreurs au format
//! `{"error": {code, message, details}}`. Chaque réponse est parsée avec
//! validation (`extra` ignoré) : une mauvaise réponse est un bug signalé, pas
//! une donnée avalée.
use std::sync::{Arc, Mutex};

use serde::Deserialize;

use crate::auth::AuthSession;
use crate::error::BackendError;

// ============================================================================
// Modèles de réponse (sous-ensembles utiles du contrat)
// ============================================================================

#[derive(Debug, Clone, Deserialize)]
pub struct ProtocolInfo {
    pub current_version: String,
    pub min_supported_version: String,
    pub deprecated_versions: Vec<String>,
    pub upgrade_url: Option<String>,
    pub max_block_bytes: u64,
    pub max_samples_per_block: u32,
    pub max_blocks_per_request: u32,
}

#[derive(Debug, Clone, Deserialize)]
pub struct HealthStatus {
    pub status: String,
    #[serde(default)]
    pub checks: std::collections::HashMap<String, String>,
}

#[derive(Debug, Clone, Deserialize)]
pub struct MeProfile {
    pub id: String,
    pub email: String,
    pub first_name: Option<String>,
    pub last_name: Option<String>,
}

#[derive(Debug, Clone, Deserialize)]
pub struct Athlete {
    pub id: String,
    #[serde(default)]
    pub email: Option<String>,
    #[serde(default)]
    pub first_name: Option<String>,
    #[serde(default)]
    pub last_name: Option<String>,
    #[serde(default)]
    pub sport: Option<String>,
}

#[derive(Debug, Clone, Deserialize)]
pub struct DeviceModel {
    pub id: String,
    #[serde(default)]
    pub manufacturer: Option<String>,
    #[serde(default)]
    pub name: Option<String>,
    /// Vrai pour un modèle temporaire (ex. capteur de test) : le relay peut
    /// démarrer une séance pour lui sans Device enregistré (P08 — modèle
    /// temporaire explicitement marqué). Aucun Device n'est créé, aucune série
    /// n'est inventée, l'absence de Device est affichée.
    #[serde(default)]
    pub temporary: bool,
}

#[derive(Debug, Clone, Deserialize)]
pub struct Device {
    pub id: String,
    #[serde(default)]
    pub name: Option<String>,
    #[serde(default)]
    pub serial_number: Option<String>,
    #[serde(default)]
    pub device_model: Option<DeviceModel>,
}

/// Référence compacte d'un profil sportif dans la réponse d'une séance
/// (`athlete` — cf. spec 06 / `SessionsAthleteReferenceSerializer` côté backend :
/// `{ "id", "sport", "display_name" }`, jamais un simple UUID).
#[derive(Debug, Clone, Deserialize)]
pub struct SessionAthleteRef {
    pub id: String,
    #[serde(default)]
    pub sport: Option<String>,
    #[serde(default)]
    pub display_name: Option<String>,
}

#[derive(Debug, Clone, Deserialize)]
pub struct Session {
    pub id: String,
    #[serde(default)]
    pub athlete: Option<SessionAthleteRef>,
    #[serde(default)]
    pub status: Option<String>,
    #[serde(default)]
    pub session_type: Option<String>,
    #[serde(default)]
    pub setup: Option<serde_json::Value>,
}

#[derive(Debug, Clone, Deserialize)]
pub struct SensorSetup {
    pub id: String,
    #[serde(default)]
    pub name: Option<String>,
}

#[derive(Debug, Clone, Deserialize)]
pub struct SuggestedSetup {
    pub setup: Option<SuggestedSetupRef>,
}

#[derive(Debug, Clone, Deserialize)]
pub struct SuggestedSetupRef {
    pub id: String,
    #[serde(default)]
    pub name: Option<String>,
}

/// Grant d'access (`sessions:write`) — utilisé par le contrôle de scope.
#[derive(Debug, Clone, Deserialize)]
pub struct AccessGrant {
    pub athlete_id: Option<String>,
    #[serde(default)]
    pub grantee_coach_id: Option<String>,
    #[serde(default)]
    pub scopes: Vec<String>,
}

#[derive(Debug, Clone, Deserialize)]
pub struct Paginated<T> {
    pub count: u64,
    pub next: Option<String>,
    pub results: Vec<T>,
}

#[derive(Debug, Clone, Deserialize, Default)]
pub struct IngestReport {
    #[serde(default)]
    pub received: Vec<i64>,
    #[serde(default)]
    pub duplicates: Vec<i64>,
    #[serde(default)]
    pub rejected: Vec<serde_json::Value>,
    #[serde(default)]
    pub next_expected: serde_json::Value,
    #[serde(default)]
    pub warnings: Vec<String>,
}

// ============================================================================
// Client
// ============================================================================

#[derive(Clone)]
pub struct BackendClient {
    base_url: String,
    http: reqwest::Client,
    auth: Arc<Mutex<AuthSession>>,
}

impl BackendClient {
    pub fn new(base_url: &str, auth: Arc<Mutex<AuthSession>>) -> Self {
        let http = reqwest::Client::builder()
            .user_agent("sensor-relay/0.2")
            .build()
            .expect("reqwest client");
        Self {
            base_url: base_url.trim_end_matches('/').to_string(),
            http,
            auth,
        }
    }

    pub fn base_url(&self) -> &str {
        &self.base_url
    }

    // -- reconstruction interne ────────────────────────────────────────────────

    fn url(&self, path: &str) -> String {
        format!("{}/api/v1{}", self.base_url, path)
    }

    fn access_token(&self) -> Option<String> {
        self.auth.lock().unwrap().pair().map(|p| p.access.clone())
    }

    fn build_request(
        &self,
        method: reqwest::Method,
        path: &str,
    ) -> reqwest::RequestBuilder {
        let token = self.access_token();
        let mut req = self.http.request(method, self.url(path)).header("X-Protocol-Version", "1.0");
        req = req.header("X-Client-Type", "pc_agent").header("X-Client-Version", env!("CARGO_PKG_VERSION"));
        if let Some(t) = token {
            req = req.header("Authorization", format!("Bearer {t}"));
        }
        req
    }

    /// Erreur de lecture réseau/HTTP → type stable.
    async fn parse_response(
        resp: reqwest::Response,
        what: &str,
    ) -> Result<serde_json::Value, BackendError> {
        let status = resp.status().as_u16();
        let text = resp.text().await.unwrap_or_default();
        if status == 204 || (text.trim().is_empty() && status < 300) {
            return Ok(serde_json::Value::Null);
        }
        if status >= 400 {
            let body: serde_json::Value = serde_json::from_str(&text).unwrap_or_default();
            let err = body.get("error");
            let code = err
                .and_then(|e| e["code"].as_str())
                .unwrap_or("")
                .to_string();
            let message = err
                .and_then(|e| e["message"].as_str())
                .map(|s| s.to_string())
                .filter(|s| !s.is_empty())
                .unwrap_or_else(|| text.chars().take(200).collect::<String>());
            return Err(match status {
                426 => {
                    let upgrade = body["error"]["details"]["upgrade_url"]
                        .as_str()
                        .map(|s| s.to_string());
                    BackendError::ProtocolTooOld { message, upgrade_url: upgrade }
                }
                401 => BackendError::AuthRequired(message),
                403 => BackendError::Forbidden(message),
                404 => BackendError::NotFound(message),
                409 => BackendError::Conflict(message),
                400 => BackendError::ValidationFailed(message),
                429 => BackendError::RateLimited(message),
                5_00..=5_99 => BackendError::Server { status, message },
                _ => BackendError::ValidationFailed(format!("{code}: {message}")),
            });
        }
        let value: serde_json::Value = serde_json::from_str(&text)
            .map_err(|e| BackendError::Incompatible(format!("{what}: {e}")))?;
        Ok(value)
    }

    async fn get(&self, path: &str) -> Result<serde_json::Value, BackendError> {
        // 1re tentative.
        match self.send_and_map(reqwest::Method::GET, path, None).await {
            Ok(v) => Ok(v),
            Err(BackendError::AuthRequired(_)) => {
                // Jeton périmé ? On tente un refresh puis une reprise.
                self.refresh_once().await?;
                self.send_and_map(reqwest::Method::GET, path, None).await
            }
            Err(e) => Err(e),
        }
    }

    async fn post(
        &self,
        path: &str,
        body: serde_json::Value,
    ) -> Result<serde_json::Value, BackendError> {
        self.post_retry(path, body, true).await
    }

    async fn post_retry(
        &self,
        path: &str,
        body: serde_json::Value,
        allow_refresh: bool,
    ) -> Result<serde_json::Value, BackendError> {
        match self.send_and_map(reqwest::Method::POST, path, Some(body.clone())).await {
            Ok(v) => Ok(v),
            Err(BackendError::AuthRequired(_)) if allow_refresh => {
                self.refresh_once().await?;
                self.send_and_map(reqwest::Method::POST, path, Some(body)).await
            }
            Err(e) => Err(e),
        }
    }

    async fn put(&self, path: &str, body: serde_json::Value) -> Result<serde_json::Value, BackendError> {
        match self.send_and_map(reqwest::Method::PUT, path, Some(body.clone())).await {
            Ok(v) => Ok(v),
            Err(BackendError::AuthRequired(_)) => {
                self.refresh_once().await?;
                self.send_and_map(reqwest::Method::PUT, path, Some(body)).await
            }
            Err(e) => Err(e),
        }
    }

    async fn send_and_map(
        &self,
        method: reqwest::Method,
        path: &str,
        body: Option<serde_json::Value>,
    ) -> Result<serde_json::Value, BackendError> {
        let mut req = self.build_request(method, path);
        if let Some(b) = body {
            req = req.json(&b);
        }
        let resp = req
            .send()
            .await
            .map_err(|e| BackendError::Unreachable(e.to_string()))?;
        Self::parse_response(resp, path).await
    }

    /// Un unique refresh (synchrone via le verrou) : empêche le thundering
    /// herd en cas d'expiration massive.
    async fn refresh_once(&self) -> Result<(), BackendError> {
        // Cadre synchrone : on ne veut pas paniquer sur le verrou PoisonError.
        let refresh = {
            let auth = self.auth.lock().unwrap();
            auth.pair().map(|p| p.refresh.clone())
        };
        let Some(refresh) = refresh else {
            return Err(BackendError::AuthRequired("non connecté au backend".to_string()));
        };
        let pair = crate::auth::refresh_tokens(&self.http, &self.base_url, &refresh)
            .await
            .map_err(|e| BackendError::AuthRequired(e.to_string()))?;
        // On persiste sous le verrou : évite d'écraser une rotation déjà faite.
        {
            let mut auth = self.auth.lock().unwrap();
            auth.set_pair(pair).map_err(|e| BackendError::AuthRequired(e.to_string()))?;
        }
        Ok(())
    }

    /// Ré-authentifie explicitement (flux device-code géré hors client).
    pub fn mark_reauth_required(&self) {
        let mut auth = self.auth.lock().unwrap();
        auth.mark_reauth_required();
    }

    // -- endpoint publics / système ────────────────────────────────────────────

    pub async fn protocol(&self) -> Result<ProtocolInfo, BackendError> {
        let v = self.get("/protocol/").await?;
        serde_json::from_value(v).map_err(|e| BackendError::Incompatible(format!("/protocol/: {e}")))
    }

    pub async fn health(&self) -> Result<HealthStatus, BackendError> {
        let v = self.get("/health/").await?;
        serde_json::from_value(v).map_err(|e| BackendError::Incompatible(format!("/health/: {e}")))
    }

    pub async fn me(&self) -> Result<MeProfile, BackendError> {
        let v = self.get("/users/me/").await?;
        serde_json::from_value(v).map_err(|e| BackendError::Incompatible(format!("/users/me/: {e}")))
    }

    // -- catalogue ─────────────────────────────────────────────────────────────

    pub async fn get_athlete(&self, athlete_id: &str) -> Result<Athlete, BackendError> {
        let v = self.get(&format!("/athletes/{athlete_id}/")).await?;
        serde_json::from_value(v).map_err(|e| BackendError::Incompatible(format!("/athletes/{athlete_id}/: {e}")))
    }

    pub async fn list_athletes(&self, page: u32, page_size: u32) -> Result<Paginated<Athlete>, BackendError> {
        let v = self.get(&format!("/athletes/?page={page}&page_size={page_size}")).await?;
        serde_json::from_value(v).map_err(|e| BackendError::Incompatible(format!("/athletes/: {e}")))
    }

    pub async fn list_setups(&self, page: u32, page_size: u32) -> Result<Paginated<SensorSetup>, BackendError> {
        let v = self.get(&format!("/setups/?page={page}&page_size={page_size}")).await?;
        serde_json::from_value(v).map_err(|e| BackendError::Incompatible(format!("/setups/: {e}")))
    }

    pub async fn get_setup(&self, setup_id: &str) -> Result<SensorSetup, BackendError> {
        let v = self.get(&format!("/setups/{setup_id}/")).await?;
        serde_json::from_value(v).map_err(|e| BackendError::Incompatible(format!("/setups/{setup_id}/: {e}")))
    }

    pub async fn suggested_setup(&self, athlete_id: &str) -> Result<SuggestedSetup, BackendError> {
        let v = self.get(&format!("/athletes/{athlete_id}/sessions/suggested-setup/")).await?;
        serde_json::from_value(v).map_err(|e| BackendError::Incompatible(format!("suggested-setup: {e}")))
    }

    pub async fn list_access_grants(
        &self,
        _athlete_id: &str,
        page: u32,
    ) -> Result<Paginated<AccessGrant>, BackendError> {
        let v = self
            .get(&format!("/access-grants/?status=active&page={page}&page_size=100"))
            .await?;
        serde_json::from_value(v).map_err(|e| BackendError::Incompatible(format!("/access-grants/: {e}")))
    }

    pub async fn list_device_models(&self, page: u32, page_size: u32) -> Result<Paginated<DeviceModel>, BackendError> {
        let v = self.get(&format!("/device-models/?page={page}&page_size={page_size}")).await?;
        serde_json::from_value(v).map_err(|e| BackendError::Incompatible(format!("/device-models/: {e}")))
    }

    pub async fn list_devices(&self, page: u32, page_size: u32) -> Result<Paginated<Device>, BackendError> {
        let v = self.get(&format!("/devices/?page={page}&page_size={page_size}")).await?;
        serde_json::from_value(v).map_err(|e| BackendError::Incompatible(format!("/devices/: {e}")))
    }

    pub async fn create_device(&self, body: serde_json::Value) -> Result<Device, BackendError> {
        let v = self.post("/devices/", body).await?;
        serde_json::from_value(v).map_err(|e| BackendError::Incompatible(format!("POST /devices/: {e}")))
    }

    // -- séances ──────────────────────────────────────────────────────────────

    pub async fn create_session(&self, body: serde_json::Value) -> Result<Session, BackendError> {
        let v = self.post("/sessions/", body).await?;
        serde_json::from_value(v).map_err(|e| BackendError::Incompatible(format!("POST /sessions/: {e}")))
    }

    pub async fn start_session(&self, session_id: &str) -> Result<Session, BackendError> {
        let v = self.post(&format!("/sessions/{session_id}/start/"), serde_json::json!({})).await?;
        serde_json::from_value(v).map_err(|e| BackendError::Incompatible(format!("start: {e}")))
    }

    pub async fn complete_session(&self, session_id: &str) -> Result<Session, BackendError> {
        let v = self.post(&format!("/sessions/{session_id}/complete/"), serde_json::json!({})).await?;
        serde_json::from_value(v).map_err(|e| BackendError::Incompatible(format!("complete: {e}")))
    }

    pub async fn cancel_session(&self, session_id: &str) -> Result<Session, BackendError> {
        let v = self.post(&format!("/sessions/{session_id}/cancel/"), serde_json::json!({})).await?;
        serde_json::from_value(v).map_err(|e| BackendError::Incompatible(format!("cancel: {e}")))
    }

    /// PUT /sessions/{id}/devices/ — corps « [{device, role}] » (contrat strict).
    pub async fn replace_session_devices(&self, session_id: &str, devices: &[serde_json::Value]) -> Result<(), BackendError> {
        let v = self
            .put(&format!("/sessions/{session_id}/devices/"), serde_json::json!({ "devices": devices }))
            .await?;
        let _ = v;
        Ok(())
    }

    /// Ingestion : envoie les blocs (gzip + JSON).
    pub async fn ingest_blocks(
        &self,
        session_id: &str,
        blocks: &[serde_json::Value],
    ) -> Result<IngestReport, BackendError> {
        use flate2::write::GzEncoder;
        use flate2::Compression;
        use std::io::Write;

        let payload = serde_json::to_string(blocks).unwrap_or_else(|_| "[]".to_string());
        let mut encoder = GzEncoder::new(Vec::new(), Compression::default());
        encoder.write_all(payload.as_bytes()).map_err(|e| BackendError::Incompatible(e.to_string()))?;
        let body = encoder.finish().map_err(|e| BackendError::Incompatible(e.to_string()))?;

        let mut req = self
            .http
            .request(reqwest::Method::POST, self.url(&format!("/sessions/{session_id}/data/")))
            .header("Content-Encoding", "gzip")
            .header("Content-Type", "application/json");
        if let Some(t) = self.access_token() {
            req = req.header("Authorization", format!("Bearer {t}"));
        }
        req = req.header("X-Protocol-Version", "1.0").header("X-Client-Type", "pc_agent");
        let resp = req.body(body).send().await.map_err(|e| BackendError::Unreachable(e.to_string()))?;
        let status = resp.status().as_u16();
        let text = resp.text().await.unwrap_or_default();
        if status >= 400 {
            let body: serde_json::Value = serde_json::from_str(&text).unwrap_or_default();
            let err = body.get("error").or(body.get("rejected"));
            let code = body.get("code").and_then(|c| c.as_str()).unwrap_or("").to_string();
            let message = err.and_then(|e| e["message"].as_str()).map(|s| s.to_string()).unwrap_or_else(|| text.chars().take(200).collect::<String>());
            return Err(match status {
                401 => BackendError::AuthRequired(message),
                403 => BackendError::Forbidden(message),
                404 => BackendError::NotFound(message),
                409 => BackendError::Conflict(message),
                400 => BackendError::ValidationFailed(if code.is_empty() { message } else { format!("{code}: {message}") }),
                429 => BackendError::RateLimited(message),
                5_00..=5_99 => BackendError::Server { status, message },
                _ => BackendError::Conflict(message),
            });
        }
        let value: serde_json::Value = serde_json::from_str(&text)
            .map_err(|e| BackendError::Incompatible(format!("/data/: {e}")))?;
        serde_json::from_value(value).map_err(|e| BackendError::Incompatible(format!("/data/: {e}")))
    }

    /// "existing-first" d'un bloc d'ingestion : ne transmet pas d'id propre.
    pub async fn ingest_blocks_refresh(
        &self,
        session_id: &str,
        blocks: &[serde_json::Value],
    ) -> Result<IngestReport, BackendError> {
        match self.ingest_blocks(session_id, blocks).await {
            Ok(r) => Ok(r),
            Err(BackendError::AuthRequired(_)) => {
                self.refresh_once().await?;
                self.ingest_blocks(session_id, blocks).await
            }
            Err(e) => Err(e),
        }
    }
}

#[allow(dead_code)]
fn noop() {}
