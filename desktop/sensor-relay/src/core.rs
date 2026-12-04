//! Cœur headless du module (P09) : authentification, outbox, envoi, capteurs, séance.
//!
//! Toutes les tâches d'arrière-plan (sondes, envoi outbox, flux d'événements)
//! sont démarrées dans `start()` et arrêtées proprement dans `shutdown()`.
use std::collections::HashMap;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};

use tokio::task::JoinHandle;

use crate::adapters::{DeviceManager, SensorAdapter};
use crate::types::ConnectionInfo;
use crate::auth::{self, AuthSession, TokenStore};
use crate::backend::BackendClient;
use crate::config::{normalize_base_url, Settings};
use crate::error::{BackendError, ControlError};
use crate::events::{EventBus, SessionEventKind};
use crate::outbox::OutboxStore;
use crate::orchestrator::{MarkerError, SessionOrchestrator, StartOptions};
use crate::prep::{self};
use crate::paths;
use crate::types::LoginState;
use crate::uploader::Uploader;

/// Préfixe des chemins de l'état d'un capteur côté backend (dernier enregistrement).
#[derive(Debug, Clone, serde::Serialize)]
struct BackendSyncRecord {
    device_id: Option<String>,
    synced: bool,
    error: Option<String>,
    temporary: bool,
}

/// Cœur du module : possède toutes les dépendances.
pub struct AgentCore {
    pub config: Mutex<Settings>,
    pub bus: Arc<EventBus>,
    pub metrics: Arc<Mutex<HashMap<String, f64>>>,
    pub outbox: Arc<OutboxStore>,
    pub devices: DeviceManager,
    pub client: Arc<BackendClient>,
    pub uploader: Arc<Uploader>,
    pub auth: Arc<Mutex<AuthSession>>,
    pub login_state: Arc<Mutex<LoginState>>,
    /// Drapeau partagé qui demande l'arrêt du flux device-code.
    login_cancel: Arc<Mutex<bool>>,
    login_task: tokio::sync::Mutex<Option<JoinHandle<()>>>,
    pub orchestrator: Arc<Mutex<Option<SessionOrchestrator>>>,
    backend_sync: Mutex<HashMap<String, BackendSyncRecord>>,
    update_info: Mutex<serde_json::Value>,
    stop_flag: Arc<AtomicBool>,
    tasks: Mutex<Vec<JoinHandle<()>>>,
    pub live_tx: Arc<Mutex<Option<tokio::sync::broadcast::Sender<Option<crate::types::SampleFrame>>>>>,
    last_conn_state: Mutex<&'static str>,
    clock_skew_samples: Mutex<Vec<f64>>,
    clock_skew_warned: Mutex<bool>,
    sensor_connected_ever: Mutex<bool>,
    last_quality: Mutex<Option<(u64, u64, u64)>>,
}

impl AgentCore {
    /// Assemble le cœur. `insecure_file` = trousseau absent → fichier 0600 explicite.
    pub fn new(
        config: Settings,
        adapters: Vec<Arc<dyn SensorAdapter>>,
        insecure_file: bool,
    ) -> Arc<Self> {
        let _ = paths::ensure_dirs();
        let base = normalize_base_url(&config.api_base_url);
        let bus = Arc::new(EventBus::new(1024));
        let metrics = Arc::new(Mutex::new(HashMap::new()));
        let outbox = Arc::new(OutboxStore::new(paths::outbox_db_path(), config.spool_max_mb));
        let devices = DeviceManager::new(adapters);
        let token_store = TokenStore::new(&base, insecure_file);
        let auth = Arc::new(Mutex::new(AuthSession::new(token_store)));
        let client = Arc::new(BackendClient::new(&base, auth.clone()));
        let uploader = Arc::new(Uploader::new(client.clone(), outbox.clone()));

        Arc::new(Self {
            config: Mutex::new(config),
            bus,
            metrics,
            outbox,
            devices,
            client,
            uploader,
            auth,
            login_state: Arc::new(Mutex::new(LoginState::default())),
            login_cancel: Arc::new(Mutex::new(false)),
            login_task: tokio::sync::Mutex::new(None),
            orchestrator: Arc::new(Mutex::new(None)),
            backend_sync: Mutex::new(HashMap::new()),
            update_info: Mutex::new(serde_json::json!({"state": "unknown", "upgrade_url": null})),
            stop_flag: Arc::new(AtomicBool::new(false)),
            tasks: Mutex::new(Vec::new()),
            live_tx: Arc::new(Mutex::new(None)),
            last_conn_state: Mutex::new("offline"),
            clock_skew_samples: Mutex::new(Vec::new()),
            clock_skew_warned: Mutex::new(false),
            sensor_connected_ever: Mutex::new(false),
            last_quality: Mutex::new(None),
        })
    }

    // -- cycle de vie ─────────────────────────────────────────────────────────

    /// Restaure la session d'authentification et lance les boucles d'envoi.
    pub async fn start(self: &Arc<Self>) {
        tracing::info!("core.demarrage");
        self.probe_update_info().await;

        self.stop_flag.store(false, Ordering::SeqCst);
        let stop = self.stop_flag.clone();

        let mut tasks = self.tasks.lock().unwrap();
        let probe_core = self.clone();
        let probe_stop = stop.clone();
        let probe_task = tokio::spawn(async move {
            probe_loop(probe_core, probe_stop).await;
        });
        tasks.push(probe_task);
        let uploader_core = self.clone();
        let uploader_stop = stop.clone();
        let uploader_task = tokio::spawn(async move {
            uploader_loop(uploader_core, uploader_stop).await;
        });
        tasks.push(uploader_task);
        let events_core = self.clone();
        let events_stop = stop.clone();
        let events_task = tokio::spawn(async move {
            events_listener(events_core, events_stop).await;
        });
        tasks.push(events_task);
        std::mem::drop(tasks);

        let _recovered = self.recover_session().await;
    }

    /// Arrêt propre (SIGTERM/SIGINT) : vider l'outbox, **jamais** terminer.
    /// Une séance en cours reste `recording` persistée — reprise au prochain
    /// démarrage. Les blocs déjà écrits sont intacts.
    pub async fn shutdown(&self) {
        tracing::info!("core.arret");
        self.stop_flag.store(true, Ordering::SeqCst);
        // 1) Login en cours : arrêt borné.
        {
            *self.login_cancel.lock().unwrap() = true;
            let mut guard = self.login_task.lock().await;
            if let Some(task) = guard.take() {
                let _ = tokio::time::timeout(std::time::Duration::from_secs(5), task).await;
            }
        }
        // 2) Tâches de fond.
        let tasks = self.tasks.lock().unwrap().drain(..).collect::<Vec<_>>();
        for task in &tasks {
            task.abort();
        }
        for task in tasks {
            let _ = task.await;
        }
        // 3) Séance en cours : suspension propre (le flux se ferme, pas de complétion).
        let state = self.orchestrator.lock().unwrap().as_ref().map(|o| o.state);
        if matches!(
            state,
            Some(crate::types::SessionState::Recording | crate::types::SessionState::NeedsAttention)
        ) {
            let orch = {
                let mut guard = self.orchestrator.lock().unwrap();
                guard.take()
            };
            if let Some(mut orch) = orch {
                orch.suspend().await;
                // La séance reste persistée « recording » — reprise au prochain démarrage.
                *self.orchestrator.lock().unwrap() = Some(orch);
            }
        }
        *self.live_tx.lock().unwrap() = None;
        // 4) Dernier passage d'envoi (borné).
        let sessions = self.outbox.sessions_with_unsent().unwrap_or_default();
        for session_id in sessions {
            let _ = tokio::time::timeout(
                std::time::Duration::from_secs(10),
                self.uploader.pump_session(&session_id),
            )
            .await;
        }
        // 5) Capteurs.
        self.devices.close_all().await;
        tracing::info!("core.arret_complet");
    }

    // -- helpers internes ──────────────────────────────────────────────────────

    pub fn metrics_inc(&self, key: &str, n: f64) {
        let mut m = self.metrics.lock().unwrap();
        *m.entry(key.to_string()).or_insert(0.0) += n;
    }

    fn metrics_gauge(&self, key: &str, n: f64) {
        self.metrics.lock().unwrap().insert(key.to_string(), n);
    }

    fn metrics_snapshot(&self) -> HashMap<String, f64> {
        self.metrics.lock().unwrap().clone()
    }

    fn update_info_json(&self) -> serde_json::Value {
        self.update_info.lock().unwrap().clone()
    }

    fn emit_alert(&self, code: &str, message: &str) {
        self.metrics_inc("alerts_emitted", 1.0);
        self.bus.publish(
            SessionEventKind::Alert,
            None,
            serde_json::json!({"code": code, "message": message}),
        );
    }

    /// Probe best-effort de `/protocol/` au démarrage (bornée, silencieuse).
    async fn probe_update_info(&self) {
        match tokio::time::timeout(std::time::Duration::from_secs(5), self.client.protocol()).await {
            Ok(Ok(info)) => {
                if let Some(url) = info.upgrade_url.clone() {
                    *self.update_info.lock().unwrap() = serde_json::json!({
                        "state": "available",
                        "upgrade_url": url,
                    });
                }
            }
            _ => {} // backend absent : « unknown », re-probé à chaque envoi
        }
    }

    /// Récupère les séances persistées (flushing/completing/recording) et les
    /// remet en route (P08 — fin après crash ou reprise de la complétion).
    async fn recover_session(&self) -> Option<()> {
        let sessions = self.outbox.list_local_sessions().unwrap_or_default();
        let mut recovered: Vec<(String, Option<String>)> = Vec::new();
        for row in sessions {
            let state = row.get("state").and_then(|v| v.as_str()).unwrap_or("");
            if matches!(
                state,
                "recording" | "stopping" | "flushing" | "completing" | "needs_attention"
            ) {
                let local_id = row.get("local_id").and_then(|v| v.as_str()).unwrap_or("").to_string();
                let server_id = row.get("server_id").and_then(|v| v.as_str()).map(|s| s.to_string());
                if !local_id.is_empty() {
                    recovered.push((local_id, server_id));
                }
            }
        }
        if recovered.is_empty() {
            return None;
        }
        // La première séance récupérable passe au premier plan.
        let (local_id, server_id) = recovered[0].clone();
        let state = self
            .outbox
            .get_local_session(&local_id)
            .unwrap_or(None)
            .and_then(|r| r.get("state").and_then(|v| v.as_str()).map(|s| s.to_string()))
            .unwrap_or_else(|| "flushing".to_string());
        let mut orch = SessionOrchestrator::new(
            local_id.clone(),
            self.bus.clone(),
            self.outbox.clone(),
            self.client.clone(),
            self.uploader.clone(),
        );
        orch.set_recovered(server_id.as_deref());
        let orch_state: crate::types::SessionState = match state.as_str() {
            "recording" => crate::types::SessionState::Recording,
            "stopping" => crate::types::SessionState::Stopping,
            "completing" => crate::types::SessionState::Completing,
            "needs_attention" => crate::types::SessionState::NeedsAttention,
            _ => crate::types::SessionState::Flushing,
        };
        orch.set_state_recovered(orch_state);
        *self.orchestrator.lock().unwrap() = Some(orch);
        tracing::info!(
            local_id = %local_id,
            state = %state,
            "core.session_recuperee"
        );
        if recovered.len() > 1 {
            self.emit_alert(
                "multiple_sessions_recoverable",
                &format!("{} séances récupérables ; la première est active.", recovered.len()),
            );
        }
        Some(())
    }

    // -- authentification ───────────────────────────────────────────────────────

    /// Démarre le flux « device code » (no-op si déjà connecté).
    pub async fn start_login(&self) -> LoginState {
        let logged_in = self.auth.lock().unwrap().logged_in();
        let task_running = self
            .login_task
            .lock()
            .await
            .as_ref()
            .map(|t| !t.is_finished())
            .unwrap_or(false);
        if logged_in || task_running {
            return self.login_state.lock().unwrap().clone();
        }
        *self.login_state.lock().unwrap() = LoginState {
            phase: "awaiting_approval".to_string(),
            ..Default::default()
        };
        *self.login_cancel.lock().unwrap() = false;

        // Pas de pool de connexions : chaque sondage repart sur une connexion fraîche.
        // Le serveur ferme les connexions inactives ; réutiliser une connexion morte
        // provoque un hyper::Error(IncompleteMessage) qui interrompt le flux device-code.
        let http_client = reqwest::Client::builder()
            .pool_max_idle_per_host(0)
            .build()
            .unwrap_or_else(|_| reqwest::Client::new());
        let base_url = self.config.lock().unwrap().api_base_url.clone();
        let cancel = self.login_cancel.clone();
        let state_ref = self.login_state.clone();
        let bus = self.bus.clone();
        let auth = self.auth.clone();
        let task = tokio::spawn(async move {
            let result = auth::run_device_flow(
                &http_client,
                &base_url,
                cancel,
                |info| {
                    let mut state = state_ref.lock().unwrap();
                    state.user_code = Some(info.user_code.clone());
                    state.verification_uri = Some(info.verification_uri.clone());
                    bus.publish(
                        SessionEventKind::Alert,
                        None,
                        serde_json::json!({"code": "device_code", "message": info.user_code.clone()}),
                    );
                },
            )
            .await;
            match result {
                Ok(pair) => {
                    let mut auth = auth.lock().unwrap();
                    if let Err(e) = auth.set_pair(pair) {
                        let mut state = state_ref.lock().unwrap();
                        state.phase = "failed".to_string();
                        state.error = Some(e);
                        return;
                    }
                    let mut state = state_ref.lock().unwrap();
                    state.phase = "completed".to_string();
                    state.error = None;
                }
                Err(auth::DeviceFlowError::Cancelled) => {
                    let mut state = state_ref.lock().unwrap();
                    state.phase = "cancelled".to_string();
                }
                Err(e) => {
                    tracing::warn!(error = %e, "core.login_echec");
                    let mut state = state_ref.lock().unwrap();
                    state.phase = "failed".to_string();
                    state.error = Some(e.to_string());
                }
            }
        });
        *self.login_task.lock().await = Some(task);
        self.login_state.lock().unwrap().clone()
    }

    /// État courant du flux device-code.
    pub fn login_status(&self) -> LoginState {
        let guard = self.auth.lock().unwrap();
        if guard.logged_in() && self.login_state.lock().unwrap().phase != "awaiting_approval" {
            return LoginState {
                phase: "completed".to_string(),
                ..Default::default()
            };
        }
        self.login_state.lock().unwrap().clone()
    }

    /// Annule le flux device-code en cours.
    pub async fn cancel_login(&self) -> LoginState {
        *self.login_cancel.lock().unwrap() = true;
        if let Some(task) = self.login_task.lock().await.take() {
            let _ = tokio::time::timeout(std::time::Duration::from_secs(5), task).await;
        }
        // Garde le slot à None après annulation : un nouveau login peut repartir.
        *self.login_task.lock().await = None;
        // Le flux a été annulé : forcer la phase si elle reste "awaiting_approval".
        let mut state = self.login_state.lock().unwrap();
        if state.phase == "awaiting_approval" {
            state.phase = "cancelled".to_string();
        }
        state.clone()
    }

    /// Déconnexion (blacklister le refresh, purge locale).
    pub async fn logout(&self) -> Result<(), ControlError> {
        self.cancel_login().await;
        let pair = self.auth.lock().unwrap().pair().map(|p| p.clone());
        let Some(pair) = pair else {
            // Déjà déconnecté : état local conservé.
            *self.login_state.lock().unwrap() = LoginState::default();
            return Ok(());
        };
        let client = reqwest::Client::new();
        let url = format!("{}/api/v1/auth/logout/", self.config.lock().unwrap().api_base_url.trim_end_matches('/'));
        let resp = client
            .post(&url)
            .json(&serde_json::json!({ "refresh": pair.refresh }))
            .header("Authorization", format!("Bearer {}", pair.access))
            .send()
            .await;
        match resp {
            Ok(r) if r.status().as_u16() == 204 || r.status().as_u16() == 401 => {
                // 204 : blacklistée côté serveur. 401 : déjà morte côté serveur —
                // la suppression locale suffit.
            }
            Ok(r) => {
                let status = r.status().as_u16();
                return Err(ControlError::BadRequest(format!(
                    "Le serveur a refusé la déconnexion (HTTP {status})."
                )));
            }
            Err(e) => {
                return Err(ControlError::BadRequest(format!(
                    "Impossible de joindre le serveur pour la déconnexion : {e}"
                )));
            }
        }
        self.auth.lock().unwrap().logout();
        *self.login_state.lock().unwrap() = LoginState::default();
        Ok(())
    }

    /// Profil de l'utilisateur connecté (None si hors connexion / hors réseau).
    pub async fn whoami(&self) -> (bool, Option<serde_json::Value>) {
        let logged_in = self.auth.lock().unwrap().logged_in();
        if !logged_in {
            return (false, None);
        }
        let r = self.client.me().await;
        match r {
            Ok(profile) => (
                true,
                Some(serde_json::json!({
                    "id": profile.id,
                    "email": profile.email,
                    "first_name": profile.first_name,
                    "last_name": profile.last_name,
                })),
            ),
            Err(_) => (true, None),
        }
    }

    /// Indique si l'auth est en état « reauth_required ».
    pub fn reauth_required(&self) -> bool {
        self.auth.lock().unwrap().reauth_required
    }

    // -- capteurs ─────────────────────────────────────────────────────────────

    /// Liste les capteurs découverts (avec leur état de connexion).
    pub async fn scan_sensors(&self) -> Result<Vec<serde_json::Value>, ControlError> {
        let descriptors = self.devices.scan().await.map_err(|e| match e {
            crate::adapters::AdapterError::Scan(msg) => ControlError::BadRequest(format!("Scan BLE impossible : {msg}")),
            crate::adapters::AdapterError::Unknown(msg) => ControlError::SensorNotFound(msg),
            crate::adapters::AdapterError::Refused(msg) => ControlError::BadRequest(format!("Scan BLE refusé : {msg}")),
        })?;
        let connected: Vec<String> = self
            .devices
            .list_connections()
            .iter()
            .filter(|c| c.connected)
            .map(|c| c.identifier.clone())
            .collect();
        Ok(descriptors
            .into_iter()
            .map(|d| {
                serde_json::json!({
                    "identifier": d.identifier,
                    "name": d.name,
                    "transport": d.transport.to_string(),
                    "connected": connected.contains(&d.identifier),
                })
            })
            .collect())
    }

    /// Liste les capteurs connectés (avec leur état de synchro backend).
    pub fn sensors_list(&self) -> Vec<serde_json::Value> {
        let conns = self.devices.list_connections();
        let sync = self.backend_sync.lock().unwrap();
        conns
            .into_iter()
            .map(|conn| {
                let channels = conn
                    .info
                    .as_ref()
                    .map(|info| {
                        info.channels
                            .iter()
                            .map(|c| serde_json::json!({
                                "id": c.id,
                                "data_type": c.data_type.to_string(),
                                "units": c.units,
                                "sample_rate": c.sample_rate,
                            }))
                            .collect::<Vec<_>>()
                    })
                    .unwrap_or_default();
                let sync_record = sync.get(&conn.identifier);
                serde_json::json!({
                    "identifier": conn.identifier,
                    "name": conn.name,
                    "connected": conn.connected,
                    "channels": channels,
                    "backend_synced": sync_record.map(|r| r.synced).unwrap_or(false),
                    "device_id": sync_record.and_then(|r| r.device_id.clone()),
                    "backend_sync_error": sync_record.and_then(|r| r.error.clone()),
                    "temporary_sensor": sync_record.map(|r| r.temporary).unwrap_or(false),
                })
            })
            .collect()
    }

    fn record_backend_sync(&self, identifier: &str, result: &serde_json::Value) {
        let mut sync = self.backend_sync.lock().unwrap();
        sync.insert(
            identifier.to_string(),
            BackendSyncRecord {
                device_id: result["device_id"].as_str().map(|s| s.to_string()),
                synced: result["device_registered"].as_bool().unwrap_or(false),
                error: result["registration_error"].as_str().map(|s| s.to_string()),
                temporary: result["temporary_sensor"].as_bool().unwrap_or(false),
            },
        );
    }

    fn forget_backend_sync(&self, identifier: &str) {
        self.backend_sync.lock().unwrap().remove(identifier);
    }

    /// Connecte un capteur (idempotent : renvoie l'état de synchro réel en cas
    /// de connexion déjà établie).
    pub async fn connect_sensor(&self, identifier: &str) -> Result<serde_json::Value, ControlError> {
        // Connexion déjà établie : on rapporte l'état d'enregistrement réel.
        if let Some(conn) = self.devices.list_connections().into_iter().find(|c| c.identifier == identifier) {
            let registration = self.register_sensor_device(&conn).await;
            self.record_backend_sync(identifier, &registration);
            return Ok(serde_json::json!({
                "identifier": identifier,
                "name": conn.name,
                "connected": true,
                "device_id": registration["device_id"],
                "device_registered": registration["device_registered"],
                "registration_error": registration["registration_error"],
                "temporary_sensor": registration["temporary_sensor"],
                "backend_synced": registration["device_registered"],
                "backend_sync_error": registration["registration_error"],
            }));
        }
        // Le périphérique doit avoir été découvert à la dernière analyse
        // (cache de l'adaptateur) — sinon l'identifiant n'est pas valide.
        let state = self
            .devices
            .connect(identifier)
            .await
            .map_err(|e| match e {
                crate::adapters::AdapterError::Unknown(_) => {
                    ControlError::SensorNotFound(identifier.to_string())
                }
                crate::adapters::AdapterError::Scan(msg) => {
                    ControlError::BadRequest(format!("Scan BLE impossible : {msg}"))
                }
                crate::adapters::AdapterError::Refused(msg) => {
                    ControlError::BadRequest(format!("Connexion BLE refusée : {msg}"))
                }
            })?;
        let conn = ConnectionInfo {
            identifier: state.descriptor.identifier.clone(),
            name: state.descriptor.name.clone(),
            transport: state.descriptor.transport,
            connected: !state.stop.load(Ordering::SeqCst),
            info: state.info.clone(),
        };
        let registration = self.register_sensor_device(&conn).await;
        self.record_backend_sync(identifier, &registration);
        Ok(serde_json::json!({
            "identifier": identifier,
            "name": conn.name,
            "connected": true,
            "device_id": registration["device_id"],
            "device_registered": registration["device_registered"],
            "registration_error": registration["registration_error"],
            "temporary_sensor": registration["temporary_sensor"],
            "backend_synced": registration["device_registered"],
            "backend_sync_error": registration["registration_error"],
        }))
    }

    /// Enregistrement best-effort du capteur côté backend (P08).
    async fn register_sensor_device(&self, conn: &ConnectionInfo) -> serde_json::Value {
        match self.link_backend_device(conn).await {
            Ok(Some(device_id)) => {
                tracing::info!(identifier = %conn.identifier, device_id = %device_id, "core.sensor_enregistre");
                serde_json::json!({
                    "device_id": device_id,
                    "device_registered": true,
                    "registration_error": null,
                    "temporary_sensor": false,
                })
            }
            Ok(None) => {
                // Modèle temporaire (P08 — exception explicite) : aucun Device
                // enregistré, aucune série inventée. Rapport honest à l'utilisateur.
                tracing::info!(identifier = %conn.identifier, "core.sensor_temporaire_non_enregistre");
                serde_json::json!({
                    "device_id": null,
                    "device_registered": false,
                    "registration_error": "Capteur temporaire (modèle marqué) — aucun Device backend lié.",
                    "temporary_sensor": true,
                })
            }
            Err(e) => {
                let msg = e.to_string();
                tracing::warn!(identifier = %conn.identifier, error = %msg, "core.sensor_enregistrement_refuse");
                self.emit_alert("sensor_registration_failed", &msg);
                serde_json::json!({
                    "device_id": null,
                    "device_registered": false,
                    "registration_error": msg,
                    "temporary_sensor": false,
                })
            }
        }
    }

    /// Rattache un capteur à son `Device` du backend (P08 — par numéro de série).
    ///
    /// Retourne `Ok(Some(id))` si un Device est lié, `Ok(None)` pour un modèle
    /// temporaire explicitement marqué (P08 — capteur de test : aucune série
    /// n'est inventée et aucun Device n'est créé ; l'absence de Device est
    /// rapportée honnêtement), `Err(…)` sinon.
    async fn link_backend_device(&self, conn: &ConnectionInfo) -> Result<Option<String>, LinkedError> {
        let info = conn
            .info
            .as_ref()
            .ok_or_else(|| LinkedError::Preparation("Capteur sans informations de modèle.".to_string()))?;
        let sensor_name = conn.name.clone();
        // P08 — modèle obligatoire (rien n'est inventé).
        let model = prep::resolve_device_model(&self.client, &info.model_code)
            .await
            .map_err(|e| LinkedError::Backend(e.to_string()))?;
        let Some(model) = model else {
            let available = match self.client.list_device_models(1, 100).await {
                Ok(batch) => batch
                    .results
                    .iter()
                    .map(|m| m.name.clone().unwrap_or_else(|| m.id.clone()))
                    .collect::<Vec<_>>()
                    .join(", "),
                Err(_) => String::new(),
            };
            let mut message = format!(
                "Le modèle « {} » du capteur « {} » n'est pas présent dans le catalogue du backend",
                info.model_code, sensor_name
            );
            if !available.is_empty() {
                message.push_str(&format!(" (présents : {available})"));
            }
            message.push('.');
            return Err(LinkedError::Preparation(message));
        };
        // Exception P08 pour les modèles temporaires (ex. capteur de test) :
        // aucune série n'est inventée, aucun Device n'est créé — la séance
        // peut démarrer sans enregistrement Device.
        if model.temporary {
            return Ok(None);
        }
        let serial = info
            .serial_number
            .clone()
            .ok_or_else(|| LinkedError::Preparation(format!(
                "Le capteur « {sensor_name} » n'expose pas de numéro de série : le Device backend n'est pas enregistré."
            )))?;
        let link = prep::link_device_by_serial(
            &self.client,
            &sensor_name,
            Some(&model.id),
            &serial,
        )
        .await
        .map_err(|e| LinkedError::Preparation(e.0))?;
        Ok(Some(link.device_id))
    }

    /// Déconnecte un capteur (ou no-op si absent).
    pub async fn disconnect_sensor(&self, identifier: &str) -> Result<(), ControlError> {
        self.devices.disconnect(identifier).await.map_err(|_| ControlError::SensorNotFound(identifier.to_string()))?;
        self.forget_backend_sync(identifier);
        Ok(())
    }

    // -- catalogue backend ────────────────────────────────────────────────────

    /// Liste des sportifs visibles par l'utilisateur.
    pub async fn list_athletes(&self) -> Result<Vec<serde_json::Value>, BackendError> {
        let page = self.client.list_athletes(1, 50).await?;
        Ok(page
            .results
            .iter()
            .map(|a| serde_json::json!({
                "id": a.id,
                "email": a.email,
                "first_name": a.first_name,
                "last_name": a.last_name,
                "sport": a.sport,
            }))
            .collect())
    }

    /// Liste des placements (setups) au catalogue.
    pub async fn list_setups(&self) -> Result<Vec<serde_json::Value>, BackendError> {
        let page = self.client.list_setups(1, 50).await?;
        Ok(page
            .results
            .iter()
            .map(|s| serde_json::json!({"id": s.id, "name": s.name}))
            .collect())
    }

    // -- séance ───────────────────────────────────────────────────────────────

    /// État de la séance active (préparation ou en cours).
    pub fn session_state(&self) -> Option<crate::types::SessionState> {
        self.orchestrator.lock().unwrap().as_ref().map(|o| o.state)
    }

    /// Préparation (P08) : scope, placement, lien capteur — sans effet de bord.
    pub async fn prepare_session(
        &self,
        athlete_id: &str,
        setup_id: Option<&str>,
        calibration_type: Option<&str>,
        sensor_identifier: Option<&str>,
    ) -> Result<serde_json::Value, ControlError> {
        let athlete = self.client.get_athlete(athlete_id).await.map_err(|e| ControlError::Preparation(e.to_string()))?;
        let verdict = prep::verify_write_scope(&self.client, &athlete).await.map_err(|e| ControlError::Preparation(e.to_string()))?;
        let mut setup_ref: Option<serde_json::Value> = None;
        if let Some(sid) = setup_id {
            let setup = self.client.get_setup(sid).await.map_err(|e| ControlError::Preparation(e.to_string()))?;
            setup_ref = Some(serde_json::json!({"id": setup.id, "name": setup.name}));
        } else if calibration_type.is_none() {
            if let Ok(Some(suggested)) = prep::resolve_setup(&self.client, athlete_id).await {
                setup_ref = Some(suggested);
            }
        }
        Ok(serde_json::json!({
            "athlete_id": athlete.id,
            "scope_ok": verdict.ok,
            "scope_detail": verdict.reason,
            "setup": setup_ref,
            "sensor_identifier": sensor_identifier,
            "calibration_type": calibration_type,
        }))
    }

    /// Contrôles préalables (P08) : tous rapportés, pas de court-circuit.
    pub async fn session_preflight(&self) -> Vec<serde_json::Value> {
        let conns = self.devices.list_connections();
        let skew = self.clock_skew_ms();
        let spool_max_mb = self.config.lock().unwrap().spool_max_mb;
        let checks = prep::run_preflight(
            &self.client,
            skew,
            !conns.is_empty(),
            &paths::data_dir(),
            spool_max_mb,
            5000.0,
        )
        .await;
        checks
            .into_iter()
            .map(|c| serde_json::json!({"name": c.name, "ok": c.ok, "detail": c.detail}))
            .collect()
    }

    /// Démarre l'enregistrement (P08) : capteur connecté requis.
    pub async fn session_start(
        &self,
        athlete_id: &str,
        setup_id: Option<&str>,
        calibration_type: Option<&str>,
        sensor_identifier: Option<&str>,
    ) -> Result<serde_json::Value, ControlError> {
        const ACTIVE: [crate::types::SessionState; 7] = [
            crate::types::SessionState::Preparing,
            crate::types::SessionState::Ready,
            crate::types::SessionState::Recording,
            crate::types::SessionState::NeedsAttention,
            crate::types::SessionState::Stopping,
            crate::types::SessionState::Flushing,
            crate::types::SessionState::Completing,
        ];
        if let Some(state) = self.session_state() {
            if ACTIVE.contains(&state) {
                return Err(ControlError::SessionAlreadyActive);
            }
        }
        // Placement transparent (auto-résolution, sauf calibration).
        let setup_id: Option<String> = match setup_id {
            Some(s) => Some(s.to_string()),
            None => {
                if calibration_type.is_none() {
                    match prep::resolve_setup(&self.client, athlete_id).await {
                        Ok(Some(suggested)) => suggested["id"].as_str().map(|s| s.to_string()),
                        _ => None,
                    }
                } else {
                    None
                }
            }
        };
        // Capteur requis.
        let conn = self.require_sensor(sensor_identifier).await?;
        let sensor_info = conn
            .info
            .clone()
            .ok_or_else(|| ControlError::SensorNotFound(sensor_identifier.unwrap_or("(aucun capteur connecté)").to_string()))?;
        // Lien backend (P08) — préalable à la séance.
        // Ok(Some(id)) → Device enregistré. Ok(None) → modèle temporaire
        // (capteur de test) : séance autorisée sans Device, aucune série
        // inventée, absence rapportée honnêtement. Err(…) → refus.
        let linked = self.link_backend_device(&conn).await;
        let (device_ids, temporary_sensor) = match linked {
            Ok(Some(id)) => {
                self.record_backend_sync(
                    &conn.identifier,
                    &serde_json::json!({
                        "device_id": id,
                        "device_registered": true,
                        "registration_error": null,
                        "temporary_sensor": false,
                    }),
                );
                (vec![id], false)
            }
            Ok(None) => {
                tracing::info!(identifier = %conn.identifier, "core.session_temporaire_sans_device");
                let msg = "Capteur temporaire (modèle marqué) — aucun Device backend enregistré.";
                self.record_backend_sync(
                    &conn.identifier,
                    &serde_json::json!({
                        "device_id": null,
                        "device_registered": false,
                        "registration_error": msg,
                        "temporary_sensor": true,
                    }),
                );
                (Vec::new(), true)
            }
            Err(e) => {
                let msg = e.to_string();
                self.record_backend_sync(
                    &conn.identifier,
                    &serde_json::json!({
                        "device_id": null,
                        "device_registered": false,
                        "registration_error": msg,
                        "temporary_sensor": false,
                    }),
                );
                return Err(match e {
                    LinkedError::Preparation(m) => ControlError::Preparation(m),
                    LinkedError::Backend(m) => ControlError::Preparation(m),
                });
            }
        };

        // Flux capteur : réception des frames + live queue.
        let Some(frames_rx) = self.devices.take_frames(&conn.identifier) else {
            return Err(ControlError::SensorNotFound(conn.identifier.clone()));
        };
        let events_rx = self.devices.take_events(&conn.identifier);
        let (live_tx, _) = tokio::sync::broadcast::channel::<Option<crate::types::SampleFrame>>(256);
        *self.live_tx.lock().unwrap() = Some(live_tx.clone());

        let device_id_attached = !device_ids.is_empty();
        let options = StartOptions {
            athlete_id: athlete_id.to_string(),
            session_type: if calibration_type.is_some() { "calibration".to_string() } else { "training".to_string() },
            setup_id,
            calibration_type: calibration_type.map(|s| s.to_string()),
            device_ids,
            temporary_sensor,
        };
        let mut orch = SessionOrchestrator::new(
            uuid::Uuid::new_v4().to_string(),
            self.bus.clone(),
            self.outbox.clone(),
            self.client.clone(),
            self.uploader.clone(),
        );
        let block_duration_ms = self.config.lock().unwrap().block_duration_ms;
        orch.start(
            options,
            frames_rx,
            events_rx,
            sensor_info,
            Some(conn.transport),
            Some(live_tx),
            block_duration_ms,
        )
        .await
        .map_err(|e| {
            *self.live_tx.lock().unwrap() = None;
            ControlError::Preparation(e)
        })?;

        let local_id = orch.local_id.clone();
        let state = orch.state;
        *self.orchestrator.lock().unwrap() = Some(orch);
        Ok(serde_json::json!({
            "local_id": local_id,
            "state": state.to_string(),
            // Modèle temporaire (P08) : aucun Device n'est enregistré.
            "temporary_sensor": temporary_sensor,
            "backend_synced": device_id_attached && !temporary_sensor,
        }))
    }

    /// Arrêt normal.
    pub async fn session_stop(&self) -> Result<serde_json::Value, ControlError> {
        self.outcome("stop").await
    }

    /// Reprise de la complétion ou fin après crash.
    pub async fn session_resume(&self) -> Result<serde_json::Value, ControlError> {
        let state = self.session_state().ok_or(ControlError::NoActiveSession)?;
        if state == crate::types::SessionState::Recording || state == crate::types::SessionState::NeedsAttention {
            self.outcome("finish_after_crash").await
        } else {
            self.outcome("resume_completion").await
        }
    }

    /// Fin forcée (perte déclarée).
    pub async fn session_force_finish(&self) -> Result<serde_json::Value, ControlError> {
        self.outcome("force_finish").await
    }

    /// Annulation locale (+ cancel backend si joignable).
    pub async fn session_cancel(&self) -> Result<serde_json::Value, ControlError> {
        let orch = {
            let mut guard = self.orchestrator.lock().unwrap();
            guard.take()
        };
        let Some(mut orch) = orch else {
            return Err(ControlError::NoActiveSession);
        };
        let state = orch.cancel().await;
        *self.live_tx.lock().unwrap() = None;
        self.bus.publish(
            SessionEventKind::StateChanged,
            None,
            serde_json::json!({"state": state.to_string()}),
        );
        Ok(serde_json::json!({"state": state.to_string()}))
    }

    async fn outcome(&self, method: &str) -> Result<serde_json::Value, ControlError> {
        let orch = {
            let mut guard = self.orchestrator.lock().unwrap();
            guard.take()
        };
        let Some(mut orch) = orch else {
            return Err(ControlError::NoActiveSession);
        };
        let result: crate::types::StopOutcome = match method {
            "stop" => orch.stop().await,
            "finish_after_crash" => orch.finish_after_crash().await,
            "resume_completion" => orch.resume_completion().await,
            "force_finish" => orch.force_finish().await,
            _ => return Err(ControlError::BadRequest(format!("méthode inconnue : {method}"))),
        };
        let done = matches!(
            result.state,
            crate::types::SessionState::Done | crate::types::SessionState::Cancelled | crate::types::SessionState::Failed
        );
        if done {
            *self.live_tx.lock().unwrap() = None;
            self.bus.publish(
                SessionEventKind::StateChanged,
                None,
                serde_json::json!({"state": result.state.to_string()}),
            );
        } else {
            // Séance toujours en cours (flushing/completing) : on la conserve.
            *self.orchestrator.lock().unwrap() = Some(orch);
        }
        Ok(serde_json::json!({
            "state": result.state.to_string(),
            "completed": result.completed,
            "offline": result.offline,
            "deadline_reached": result.deadline_reached,
            "unsent_blocks": result.unsent_blocks,
        }))
    }

    /// Ajouter un marqueur.
    pub async fn add_marker(&self, kind: &str, text: Option<&str>) -> Result<serde_json::Value, ControlError> {
        if !crate::types::MARKER_KINDS.contains(&kind) {
            return Err(ControlError::BadRequest(format!(
                "Type de marqueur inconnu : {kind} (valides : {})",
                crate::types::MARKER_KINDS.join(", ")
            )));
        }
        let orch = {
            let mut guard = self.orchestrator.lock().unwrap();
            guard.take()
        };
        let Some(orch) = orch else {
            return Err(ControlError::NoActiveSession);
        };
        let result = orch.add_marker(kind, text).await;
        *self.orchestrator.lock().unwrap() = Some(orch);
        match result {
            Ok(offset_ms) => Ok(serde_json::json!({"offset_ms": offset_ms})),
            Err(MarkerError::NotRecording) => Err(ControlError::BadRequest("Marqueur possible uniquement pendant l'enregistrement".to_string())),
            Err(MarkerError::NoBackendSession) => Err(ControlError::BadRequest("Séance backend inconnue".to_string())),
            Err(MarkerError::UnknownKind(_)) => Err(ControlError::BadRequest("Type de marqueur inconnu".to_string())),
        }
    }

    async fn require_sensor(&self, identifier: Option<&str>) -> Result<ConnectionInfo, ControlError> {
        let conns = self.devices.list_connections();
        if conns.is_empty() {
            return Err(ControlError::SensorNotFound(identifier.unwrap_or("(aucun capteur connecté)").to_string()));
        }
        if identifier.is_none() {
            return Ok(conns.into_iter().next().unwrap());
        }
        let Some(id) = identifier else { return Err(ControlError::NoActiveSession) };
        for conn in conns {
            if conn.identifier == id {
                return Ok(conn);
            }
        }
        Err(ControlError::SensorNotFound(id.to_string()))
    }

    // -- outbox ───────────────────────────────────────────────────────────────

    /// Statistiques de l'outbox.
    pub fn outbox_stats(&self) -> serde_json::Value {
        let stats = self.outbox.pending_stats(None).unwrap_or_default();
        let sessions = self.outbox.sessions_with_unsent().unwrap_or_default();
        let size = self.outbox.size_bytes().unwrap_or(0);
        serde_json::json!({
            "pending_blocks": stats.pending_blocks,
            "inflight_blocks": stats.inflight_blocks,
            "rejected_blocks": stats.rejected_blocks,
            "acked_blocks": stats.acked_blocks,
            "total_bytes": size,
            "sessions": sessions,
        })
    }

    /// Relance les blocs rejetés (remet en attente).
    pub fn retry_rejected(&self, session_id: Option<&str>) -> Result<usize, ControlError> {
        let n = self.outbox.release_inflight(session_id).map_err(|e| ControlError::BadRequest(e))?;
        Ok(n as usize)
    }

    // -- réglages ─────────────────────────────────────────────────────────────

    /// Vue des réglages courants.
    pub fn settings_view(&self) -> serde_json::Value {
        let config = self.config.lock().unwrap();
        serde_json::json!({
            "api_base_url": config.api_base_url.trim_end_matches('/'),
            "web_base_url": config.web_base_url.as_deref().map(|u| u.trim_end_matches('/')),
            "block_duration_ms": config.block_duration_ms,
            "spool_max_mb": config.spool_max_mb,
            "autostart_enabled": config.autostart_enabled,
        })
    }

    /// Met à jour et persiste les réglages (P12).
    pub fn update_settings(
        &self,
        api_base_url: Option<&str>,
        web_base_url: Option<&str>,
        block_duration_ms: Option<u64>,
        spool_max_mb: Option<u64>,
        autostart_enabled: Option<bool>,
    ) -> Result<serde_json::Value, ControlError> {
        let mut new_config = self.config.lock().unwrap().clone();
        if let Some(v) = api_base_url {
            if v.trim().is_empty() {
                return Err(ControlError::BadRequest("api_base_url ne peut pas être vide".to_string()));
            }
            new_config.api_base_url = normalize_base_url(v);
        }
        if let Some(v) = web_base_url {
            new_config.web_base_url = if v.trim().is_empty() { None } else { Some(normalize_base_url(v)) };
        }
        if let Some(v) = block_duration_ms {
            if v == 0 {
                return Err(ControlError::BadRequest("block_duration_ms doit être > 0".to_string()));
            }
            new_config.block_duration_ms = v;
        }
        if let Some(v) = spool_max_mb {
            if v == 0 {
                return Err(ControlError::BadRequest("spool_max_mb doit être > 0".to_string()));
            }
            new_config.spool_max_mb = v;
        }
        if let Some(v) = autostart_enabled {
            new_config.autostart_enabled = v;
        }
        new_config.validate().map_err(|e| ControlError::BadRequest(e))?;
        new_config.save().map_err(|e| ControlError::BadRequest(format!("sauvegarde impossible : {e}")))?;
        let restart_for: Vec<&str> = if api_base_url.is_some() && normalize_base_url(api_base_url.unwrap()) != self.client.base_url() {
            vec!["api_base_url"]
        } else {
            vec![]
        };
        *self.config.lock().unwrap() = new_config;
        Ok(serde_json::json!({
            "settings": self.settings_view(),
            "restart_required_for": restart_for,
        }))
    }

    // -- diagnostics ──────────────────────────────────────────────────────────

    /// Export sans échantillons ni jetons (confidentialité).
    pub async fn export_diagnostics(&self) -> serde_json::Value {
        let events = self
            .bus
            .history_json(200)
            .into_iter()
            .collect::<Vec<_>>();
        serde_json::json!({
            "version": env!("CARGO_PKG_VERSION"),
            "status": self.status().await,
            "events": events,
        })
    }

    /// Statut agrégé (P13).
    pub async fn status(&self) -> serde_json::Value {
        let orch_guard = self.orchestrator.lock().unwrap();
        let mut session: Option<serde_json::Value> = None;
        let mut quality: Option<serde_json::Value> = None;
        if let Some(orch) = orch_guard.as_ref() {
            session = Some(serde_json::json!({
                "local_id": orch.local_id,
                "backend_session_id": orch.backend_session_id,
                "state": orch.state.to_string(),
                "session_type": orch.session_type,
                "athlete_id": orch.athlete_id,
            }));
            if let Some(pipeline) = &orch.pipeline {
                let report = pipeline.quality.lock().unwrap().clone();
                quality = Some(serde_json::json!({
                    "frames_received": report.frames_received,
                    "samples_received": report.samples_received,
                    "samples_emitted": report.samples_emitted,
                    "dropped_samples": report.dropped_samples_by_cause,
                    "measured_frequency_hz": report.measured_frequency_hz,
                }));
            }
        }
        let skew = self.clock_skew_ms();
        if let Some(s) = skew {
            self.metrics_gauge("clock_skew_ms", s);
        }
        let outbox_stats = self.outbox_stats();
        self.metrics_gauge(
            "outbox_depth",
            outbox_stats["pending_blocks"].as_f64().unwrap_or(0.0) + outbox_stats["inflight_blocks"].as_f64().unwrap_or(0.0),
        );
        self.fold_session_quality(orch_guard.as_ref());
        let auth_guard = self.auth.lock().unwrap();
        let logged_in = auth_guard.logged_in();
        let reauth_required = auth_guard.reauth_required;
        drop(auth_guard);
        let config = self.config.lock().unwrap();
        serde_json::json!({
            "connection": self.last_conn_state.lock().unwrap().to_string(),
            "clock_skew_ms": skew,
            "server": {"base_url": config.api_base_url.trim_end_matches('/')},
            "auth": {"logged_in": logged_in, "reauth_required": reauth_required},
            "update": self.update_info_json(),
            "sensors": self.sensors_list(),
            "session": session,
            "outbox": outbox_stats,
            "quality": quality,
            "metrics": self.metrics_snapshot(),
        })
    }

    /// Ajoute la progression de la séance courante aux compteurs du daemon.
    fn fold_session_quality(&self, orch: Option<&SessionOrchestrator>) {
        let Some(orch) = orch else { return };
        let Some(pipeline) = &orch.pipeline else { return };
        let report = pipeline.quality.lock().unwrap();
        let cur = (
            report.frames_received,
            report.blocks_produced,
            report.dropped_total(),
        );
        let mut last = self.last_quality.lock().unwrap();
        if let Some(prev) = *last {
            self.metrics_inc("frames_received", (cur.0.saturating_sub(prev.0)) as f64);
            self.metrics_inc("blocks_formatted", (cur.1.saturating_sub(prev.1)) as f64);
            self.metrics_inc("samples_dropped", (cur.2.saturating_sub(prev.2)) as f64);
        }
        *last = Some(cur);
    }

    /// Décalage d'horloge estimé (médiane des échantillons).
    fn clock_skew_ms(&self) -> Option<f64> {
        let samples = self.clock_skew_samples.lock().unwrap();
        if samples.is_empty() {
            return None;
        }
        let mut s = samples.clone();
        s.sort_by(|a, b| a.partial_cmp(b).unwrap_or(std::cmp::Ordering::Equal));
        let mid = s.len() / 2;
        Some(if s.len() % 2 == 1 { s[mid] } else { (s[mid - 1] + s[mid]) / 2.0 })
    }

    /// Enregistre un échantillon de décalage horloge (P07).
    fn record_clock_sample(&self, offset_ms: f64) {
        let mut samples = self.clock_skew_samples.lock().unwrap();
        samples.push(offset_ms);
        if samples.len() > 32 {
            let drop = samples.len() - 32;
            samples.drain(0..drop);
        }
        let skew = self.clock_skew_ms().unwrap_or(0.0);
        if skew.abs() > 5000.0 {
            let mut warned = self.clock_skew_warned.lock().unwrap();
            if !*warned {
                *warned = true;
                self.emit_alert(
                    "clock_skew",
                    &format!("Décalage d'horloge estimé : {skew:+.0} ms (seuil 5000 ms)."),
                );
            }
        } else {
            *self.clock_skew_warned.lock().unwrap() = false;
        }
    }

    /// Enregistre un succès réseau (état online + horloge).
    pub fn record_success(&self, server_time: Option<&str>) {
        if let Some(ts) = server_time {
            if let Ok(server) = chrono::DateTime::parse_from_rfc3339(ts) {
                let now = chrono::Utc::now();
                let offset_ms = (server.with_timezone(&chrono::Utc) - now).num_milliseconds() as f64;
                self.record_clock_sample(offset_ms);
            }
        }
        let mut state = self.last_conn_state.lock().unwrap();
        if *state != "online" && *state == "offline" {
            self.metrics_inc("backend_reconnections", 1.0);
        }
        *state = "online";
        self.bus.publish(
            SessionEventKind::StateChanged,
            None,
            serde_json::json!({"state": "online", "scope": "connection"}),
        );
    }

    /// Enregistre un échec réseau (hors ligne ou re-auth).
    pub fn record_failure(&self, err: &BackendError) {
        match err {
            BackendError::AuthRequired(_) => {
                let mut state = self.last_conn_state.lock().unwrap();
                if *state != "reauth_required" {
                    *state = "reauth_required";
                    self.auth.lock().unwrap().mark_reauth_required();
                    self.bus.publish(
                        SessionEventKind::StateChanged,
                        None,
                        serde_json::json!({"state": "reauth_required", "scope": "connection"}),
                    );
                }
            }
            _ => {
                let mut state = self.last_conn_state.lock().unwrap();
                *state = "offline";
                self.bus.publish(
                    SessionEventKind::StateChanged,
                    None,
                    serde_json::json!({"state": "offline", "scope": "connection"}),
                );
            }
        }
    }

    /// Enregistre un succès réseau sans décalage d'horloge (sonde `/health/`).
    pub fn record_probe_success(&self) {
        let mut state = self.last_conn_state.lock().unwrap();
        if *state != "online" && *state == "offline" {
            self.metrics_inc("backend_reconnections", 1.0);
        }
        *state = "online";
        self.bus.publish(
            SessionEventKind::StateChanged,
            None,
            serde_json::json!({"state": "online", "scope": "connection"}),
        );
    }

    /// Liveness : flux live actif (une séance en cours d'enregistrement).
    pub fn live_active(&self) -> bool {
        self.live_tx.lock().unwrap().is_some() && self.orchestrator.lock().unwrap().is_some()
    }

    /// Abonne un client au flux live (WebSocket).
    pub fn live_subscribe(&self) -> Option<tokio::sync::broadcast::Receiver<Option<crate::types::SampleFrame>>> {
        self.live_tx.lock().unwrap().as_ref().map(|tx| tx.subscribe())
    }

    /// Dernier passage d'envoi (alerte transitoire).
    pub fn last_upload_alert(&self, message: &str) {
        self.emit_alert("upload", message);
    }

}

// -- types internes ────────────────────────────────────────────────────────────

/// Erreur de liaison d'un capteur (P08) — message affichable.
#[derive(Debug, thiserror::Error)]
enum LinkedError {
    #[error("{0}")]
    Preparation(String),
    #[error("{0}")]
    Backend(String),
}

// -- boucles d'arrière-plan ───────────────────────────────────────────────────

/// Boucle d'envoi : purge les séances en attente, tolérante aux erreurs.
async fn uploader_loop(core: Arc<AgentCore>, stop: Arc<AtomicBool>) {
    while !stop.load(Ordering::SeqCst) {
        let sessions = core.outbox.sessions_with_unsent().unwrap_or_default();
        for session_id in sessions {
            if stop.load(Ordering::SeqCst) {
                return;
            }
            let result = core.uploader.pump_session(&session_id).await;
            if result.rejected_permanent > 0 {
                core.emit_alert(
                    "upload_rejected",
                    &format!("{} bloc(s) rejeté(s) définitivement.", result.rejected_permanent),
                );
            } else if result.transient_retries > 0 {
                core.last_upload_alert("Envoi retardé (transitoire).");
            }
        }
        tokio::time::sleep(std::time::Duration::from_secs(1)).await;
    }
}

/// Sonde de connexion : `/health/` périodique, état online/offline/reauth_required.
async fn probe_loop(core: Arc<AgentCore>, stop: Arc<AtomicBool>) {
    let mut failures = 0u32;
    loop {
        if stop.load(Ordering::SeqCst) {
            return;
        }
        match core.client.health().await {
            Ok(_) => {
                failures = 0;
                core.record_probe_success();
            }
            Err(e) => {
                failures = failures.saturating_add(1);
                let delay = failures.clamp(1, 5) * 2;
                tracing::debug!(error = %e, "probe_echec");
                core.record_failure(&e);
                if stop.load(Ordering::SeqCst) {
                    return;
                }
                tokio::time::sleep(std::time::Duration::from_secs(delay as u64)).await;
                continue;
            }
        }
        // Backoff borné : 10 s entre deux sondes.
        tokio::time::sleep(std::time::Duration::from_secs(10)).await;
    }
}

/// Listener d'événements de capteur connectés (P13 — compteur de reconnexions).
async fn events_listener(core: Arc<AgentCore>, stop: Arc<AtomicBool>) {
    let mut queue = core.bus.subscribe();
    while !stop.load(Ordering::SeqCst) {
        match tokio::time::timeout(std::time::Duration::from_secs(1), queue.recv()).await {
            Ok(Ok(event)) => {
                if event.kind == SessionEventKind::SensorConnected {
                    let mut ever = core.sensor_connected_ever.lock().unwrap();
                    if *ever {
                        core.metrics_inc("sensor_reconnections", 1.0);
                    }
                    *ever = true;
                }
            }
            Ok(Err(_)) => {
                // Laggard : re-abonner.
                queue = core.bus.subscribe();
            }
            Err(_) => continue, // heartbeat
        }
        if stop.load(Ordering::SeqCst) {
            return;
        }
    }
}
