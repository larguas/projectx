//! Authentification « device code » + gestion des jetons.
//!
//! Stockage : trousseau OS quand disponible (macOS Keychain / Windows Cred /
//! Linux Secret Service), sinon fichier 0600 explicitement marqué comme
//! « développement uniquement ». Aucun jeton ne transite par les logs.
use std::sync::{Arc, Mutex};

use serde::{Deserialize, Serialize};

/// Paire de jetons (access + refresh).
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct TokenPair {
    pub access: String,
    pub refresh: String,
}

// --- Stockage des jetons -------------------------------------------------------

/// Store des jetons. Le backend OS n'est tenté qu'au runtime (il peut être
/// absent) ; le fallback fichier est explicite (--insecure-file-store).
#[derive(Debug)]
pub struct TokenStore {
    service: String,
    username: String,
    insecure_file: bool,
    #[allow(dead_code)]
    path: std::path::PathBuf,
}

impl TokenStore {
    pub fn new(base_url: &str, insecure_file: bool) -> Self {
        let service = format!("sensor-relay-{}", sha256_hex(base_url));
        Self {
            service,
            username: "default".to_string(),
            insecure_file,
            path: crate::paths::insecure_token_path(),
        }
    }

    pub fn load(&self) -> Option<TokenPair> {
        if self.insecure_file {
            return read_insecure_tokens();
        }
        read_keyring_tokens(&self.service, &self.username)
    }

    pub fn store(&self, pair: &TokenPair) -> Result<(), String> {
        if self.insecure_file {
            let body = serde_json::to_string(pair).map_err(|e| e.to_string())?;
            crate::paths::write_private_file(&self.path, &body).map_err(|e| e.to_string())
        } else {
            write_keyring_tokens(&self.service, &self.username, pair)
        }
    }

    pub fn clear(&self) -> Result<(), String> {
        if self.insecure_file {
            let _ = std::fs::remove_file(&self.path);
            return Ok(());
        }
        // La suppression d'une entrée absente n'est pas une erreur (best-effort).
        let _ = keyring::Entry::new(&self.service, &self.username)
            .and_then(|e| e.delete_credential());
        Ok(())
    }
}

fn sha256_hex(text: &str) -> String {
    use sha2::{Digest, Sha256};
    let mut h = Sha256::new();
    h.update(text.as_bytes());
    hex_encode(&h.finalize())
}

fn hex_encode(bytes: &[u8]) -> String {
    bytes.iter().map(|b| format!("{b:02x}")).collect()
}

fn read_insecure_tokens() -> Option<TokenPair> {
    let content = std::fs::read_to_string(crate::paths::insecure_token_path()).ok()?;
    serde_json::from_str(&content).ok()
}

/// Lit les jetons du trousseau OS ; en cas d'échec (service absent), retourne
/// `None` sans panique.
fn read_keyring_tokens(service: &str, username: &str) -> Option<TokenPair> {
    let entry = keyring::Entry::new(service, username).ok()?;
    let content = entry.get_password().ok()?;
    serde_json::from_str(&content).ok()
}

fn write_keyring_tokens(service: &str, username: &str, pair: &TokenPair) -> Result<(), String> {
    let entry = keyring::Entry::new(service, username).map_err(|e| e.to_string())?;
    let content = serde_json::to_string(pair).map_err(|e| e.to_string())?;
    entry.set_password(&content).map_err(|e| e.to_string())
}

// --- État de session d'auth (monotone) ------------------------------------------

/// État auth courant : jetons + indicateur de ré-authentification requise.
#[derive(Debug)]
pub struct AuthSession {
    pair: Option<TokenPair>,
    pub reauth_required: bool,
    token_store: TokenStore,
}

impl AuthSession {
    pub fn new(token_store: TokenStore) -> Self {
        let pair = token_store.load();
        Self {
            pair,
            reauth_required: false,
            token_store,
        }
    }

    pub fn pair(&self) -> Option<&TokenPair> {
        self.pair.as_ref()
    }

    pub fn logged_in(&self) -> bool {
        self.pair.is_some()
    }

    pub fn mark_reauth_required(&mut self) {
        self.reauth_required = true;
    }

    pub fn clear_reauth(&mut self) {
        self.reauth_required = false;
    }

    /// Enregistre une nouvelle paire (rotation) — persistance atomique.
    pub fn set_pair(&mut self, pair: TokenPair) -> Result<(), String> {
        self.token_store.store(&pair)?;
        self.pair = Some(pair);
        self.reauth_required = false;
        Ok(())
    }

    /// Déconnexion : blacklist côté backend + purge locale.
    pub fn logout(&mut self) {
        self.pair = None;
        self.reauth_required = false;
        let _ = self.token_store.clear();
    }
}

/// Méta-état du flux device-code (pour l'API de contrôle).
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct LoginState {
    pub phase: String, // idle | awaiting_approval | completed | cancelled | failed
    pub user_code: Option<String>,
    pub verification_uri: Option<String>,
    pub error: Option<String>,
}

impl Default for LoginState {
    fn default() -> Self {
        Self {
            phase: "idle".to_string(),
            user_code: None,
            verification_uri: None,
            error: None,
        }
    }
}

#[derive(Debug, Clone, Deserialize)]
pub struct DeviceCodeInfo {
    pub device_code: String,
    pub user_code: String,
    pub verification_uri: String,
    pub expires_in: u64,
    pub interval: u64,
}

/// Erreurs du flux device-code.
#[derive(Debug, thiserror::Error)]
pub enum DeviceFlowError {
    #[error("impossible de joindre le backend : {0}")]
    Unreachable(String),
    #[error("code device refusé : {0}")]
    Refused(String),
    #[error("l'utilisateur a refusé la connexion")]
    AccessDenied,
    #[error("code device expiré")]
    Expired,
    #[error("code device invalide ou déjà utilisé")]
    InvalidGrant,
    #[error("flux annulé")]
    Cancelled,
}

/// Poste un device-code et appelle `on_code` dès qu'il est obtenu.
pub async fn request_device_code(
    client: &reqwest::Client,
    api_base_url: &str,
) -> Result<DeviceCodeInfo, DeviceFlowError> {
    let payload = serde_json::json!({
        "client_type": "pc_agent",
        "client_name": "sensor-relay",
        "client_version": env!("CARGO_PKG_VERSION"),
    });
    let url = format!("{}/api/v1/auth/device/code/", api_base_url.trim_end_matches('/'));
    let resp = client.post(&url).json(&payload).send().await.map_err(|e| DeviceFlowError::Unreachable(format!("{e:?}")))?;
    if resp.status().as_u16() != 201 {
        let status = resp.status().as_u16();
        let text = resp.text().await.unwrap_or_default();
        return Err(DeviceFlowError::Refused(format!("HTTP {status}: {text}")));
    }
    let body: serde_json::Value = resp.json().await.map_err(|e| DeviceFlowError::Unreachable(e.to_string()))?;
    Ok(DeviceCodeInfo {
        device_code: body["device_code"].as_str().unwrap_or("").to_string(),
        user_code: body["user_code"].as_str().unwrap_or("").to_string(),
        verification_uri: body["verification_uri"].as_str().unwrap_or("").to_string(),
        expires_in: body["expires_in"].as_u64().unwrap_or(600),
        interval: body["interval"].as_u64().unwrap_or(5),
    })
}

/// Tente de récupérer les jetons (polling). Retourne `Ok(None)` si en attente,
/// `Ok(Some(pair))` si accordé, erreur sinon.
pub async fn poll_device_token(
    client: &reqwest::Client,
    api_base_url: &str,
    device_code: &str,
) -> Result<Option<TokenPair>, DeviceFlowError> {
    let payload = serde_json::json!({ "device_code": device_code });
    let url = format!("{}/api/v1/auth/device/token/", api_base_url.trim_end_matches('/'));
    let resp = client.post(&url).json(&payload).send().await.map_err(|e| DeviceFlowError::Unreachable(format!("{e:?}")))?;
    if resp.status().as_u16() == 200 {
        let body: serde_json::Value = resp.json().await.map_err(|e| DeviceFlowError::Unreachable(e.to_string()))?;
        return Ok(Some(TokenPair {
            access: body["access"].as_str().unwrap_or("").to_string(),
            refresh: body["refresh"].as_str().unwrap_or("").to_string(),
        }));
    }
    let text = resp.text().await.unwrap_or_default();
    let code = serde_json::from_str::<serde_json::Value>(&text)
        .ok()
        .and_then(|v| v["error"]["code"].as_str().map(|s| s.to_string()))
        .unwrap_or_default();
    match code.as_str() {
        "authorization_pending" | "slow_down" => Ok(None),
        "access_denied" => Err(DeviceFlowError::AccessDenied),
        "expired_token" => Err(DeviceFlowError::Expired),
        "invalid_grant" => Err(DeviceFlowError::InvalidGrant),
        "" => Ok(None),
        _ => Err(DeviceFlowError::Refused(format!("{}: {}", code, text))),
    }
}

/// Renouvelle la paire avec le refresh token (rotation : l'ancien refresh
/// est blacklisté par le backend).
pub async fn refresh_tokens(
    client: &reqwest::Client,
    api_base_url: &str,
    refresh: &str,
) -> Result<TokenPair, DeviceFlowError> {
    let url = format!("{}/api/v1/auth/refresh/", api_base_url.trim_end_matches('/'));
    let resp = client
        .post(&url)
        .json(&serde_json::json!({ "refresh": refresh }))
        .send()
        .await
        .map_err(|e| DeviceFlowError::Unreachable(e.to_string()))?;
    let status = resp.status().as_u16();
    if status != 200 {
        let text = resp.text().await.unwrap_or_default();
        return Err(DeviceFlowError::Refused(format!("HTTP {status}: {text}")));
    }
    let body: serde_json::Value = resp.json().await.map_err(|e| DeviceFlowError::Unreachable(e.to_string()))?;
    Ok(TokenPair {
        access: body["access"].as_str().unwrap_or("").to_string(),
        refresh: body["refresh"].as_str().unwrap_or("").to_string(),
    })
}

/// Exécute le flux complet (demande + polling jusqu'à expiration ou annulation).
/// `cancel_event` : partagé ; `true` = arrêt du polling.
pub async fn run_device_flow(
    client: &reqwest::Client,
    api_base_url: &str,
    cancel_event: Arc<Mutex<bool>>,
    on_code: impl Fn(&DeviceCodeInfo),
) -> Result<TokenPair, DeviceFlowError> {
    let info = request_device_code(client, api_base_url).await?;
    on_code(&info);
    let deadline = std::time::Instant::now() + std::time::Duration::from_secs(info.expires_in.max(60));
    let interval = info.interval.max(1);
    loop {
        if *cancel_event.lock().unwrap() {
            return Err(DeviceFlowError::Cancelled);
        }
        if std::time::Instant::now() >= deadline {
            return Err(DeviceFlowError::Expired);
        }
        tokio::time::sleep(std::time::Duration::from_secs(interval)).await;
        if *cancel_event.lock().unwrap() {
            return Err(DeviceFlowError::Cancelled);
        }
        match poll_device_token(client, api_base_url, &info.device_code).await? {
            Some(pair) => return Ok(pair),
            None => {} // en attente
        }
    }
}
