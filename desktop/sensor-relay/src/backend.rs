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
pub struct DeviceModel {
    pub id: String,
    #[serde(default)]
    pub manufacturer: Option<String>,
    #[serde(default)]
    pub name: Option<String>,
    /// Vrai pour un modèle temporaire (ex. capteur de test) : le relay
    /// enregistre un Device pour lui SANS série (jamais inventée) (P08 — modèle
    /// temporaire explicitement marqué). Le Device apparaît côté backend et
    /// la séance s'envoie normalement.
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
// Erreurs backend
// ============================================================================

/// Mappe une erreur HTTP du backend vers un [`BackendError`] stable.
///
/// Format du contrat : `{"error": {code, message, details}}`. Le `code` est
/// **préfixé au message** (ex. `"not_recording: La séance est au statut …"`) :
/// l'uploader s'en sert pour classer les rejets permanents — sans ce préfixe,
/// aucune raison backend n'est reconnaissable et tout redevient « transitoire »
/// (boucle de réessai infinie).
fn map_error(status: u16, text: &str) -> BackendError {
    let body: serde_json::Value = serde_json::from_str(text).unwrap_or_default();
    let err = body.get("error").or_else(|| body.get("rejected"));
    let code = err
        .and_then(|e| e["code"].as_str())
        .unwrap_or("")
        .to_string();
    let message = err
        .and_then(|e| e["message"].as_str())
        .map(|s| s.to_string())
        .filter(|s| !s.is_empty())
        .unwrap_or_else(|| text.chars().take(200).collect::<String>());
    let full = if code.is_empty() {
        message
    } else {
        format!("{code}: {message}")
    };
    match status {
        426 => {
            let upgrade = body["error"]["details"]["upgrade_url"]
                .as_str()
                .map(|s| s.to_string());
            BackendError::ProtocolTooOld { message: full, upgrade_url: upgrade }
        }
        401 => BackendError::AuthRequired(full),
        403 => BackendError::Forbidden(full),
        404 => BackendError::NotFound(full),
        409 => BackendError::Conflict(full),
        400 => BackendError::ValidationFailed(full),
        429 => BackendError::RateLimited(full),
        5_00..=5_99 => BackendError::Server { status, message: full },
        _ => BackendError::ValidationFailed(full),
    }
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
            return Err(map_error(status, &text));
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
            // Conflit de contenu (409 `conflict`) : le backend a ingéré les blocs
            // valides et renvoie le RAPPORT COMPLET en corps — l'acquittement et
            // les rejets par bloc priment sur le code HTTP. Sans cela, tout le lot
            // serait classé transitoire et la séquence en conflit engorgerait la
            // file pendant plusieurs passages (gel de tête de file). Le 409
            // `not_recording` (corps sans rapport) garde son chemin rejet permanent.
            if status == 409 {
                if let Ok(report) = serde_json::from_str::<IngestReport>(&text) {
                    if !report.received.is_empty()
                        || !report.duplicates.is_empty()
                        || !report.rejected.is_empty()
                    {
                        return Ok(report);
                    }
                }
            }
            // Le code backend (`error.code`) doit être préfixé au message :
            // l'uploader reconnaît `not_recording` / `unknown_session` grâce à
            // lui (avant : lu au mauvais endroit → jamais préfixé → tout era
            // classé transitoire et réessayé indéfiniment).
            return Err(map_error(status, &text));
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

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn map_error_prefixe_le_code_backend() {
        // Corps réel du backend (feature 07) : `{"error": {code, message, …}}`.
        let body = r#"{"error":{"code":"too_many_blocks","message":"Maximum 20 blocs par requête (reçu : 50).","details":{}}}"#;
        match map_error(400, body) {
            BackendError::ValidationFailed(m) => {
                assert!(m.starts_with("too_many_blocks: "), "{m}");
                assert!(m.contains("Maximum 20 blocs"), "{m}");
            }
            other => panic!("attendu ValidationFailed, reçu {other:?}"),
        }

        let body = r#"{"error":{"code":"not_recording","message":"La séance est au statut « completed » ; l'ingestion exige le statut « recording »."}}"#;
        match map_error(409, body) {
            BackendError::Conflict(m) => assert!(m.contains("not_recording"), "{m}"),
            other => panic!("attendu Conflict, reçu {other:?}"),
        }

        match map_error(
            401,
            r#"{"error":{"code":"token_not_valid","message":"Jeton invalide."}}"#,
        ) {
            BackendError::AuthRequired(m) => assert!(m.starts_with("token_not_valid: "), "{m}"),
            other => panic!("attendu AuthRequired, reçu {other:?}"),
        }
    }

    #[test]
    fn map_error_426_conserve_upgrade_url() {
        let body = r#"{"error":{"code":"protocol_deprecated","message":"Protocole refusé","details":{"upgrade_url":"https://example.org/up"}}}"#;
        match map_error(426, body) {
            BackendError::ProtocolTooOld { message, upgrade_url } => {
                assert_eq!(upgrade_url.as_deref(), Some("https://example.org/up"));
                assert!(message.contains("protocol_deprecated"), "{message}");
            }
            other => panic!("attendu ProtocolTooOld, reçu {other:?}"),
        }
    }

    #[test]
    fn map_error_tolere_corps_cassecordes() {
        // JSON invalide / `error` absent : jamais de panique, le texte brut sert
        // de message de repli.
        match map_error(500, "boom pas du JSON") {
            BackendError::Server { status, message } => {
                assert_eq!(status, 500);
                assert!(message.contains("boom"), "{message}");
            }
            other => panic!("attendu Server, reçu {other:?}"),
        }
        assert!(matches!(
            map_error(400, r#"{"detail"="x"}"#),
            BackendError::ValidationFailed(_)
        ));
        assert!(matches!(
            map_error(404, "{}"),
            BackendError::NotFound(m) if m.is_empty() || !m.contains(':')
        ));
    }
}
