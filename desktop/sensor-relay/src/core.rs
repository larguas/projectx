//! Cœur headless du module (P19) : authentification, outbox, envoi, capteurs,
//! acquisition matérielle pilotée par le backend via WebSocket.
//!
//! Le relay est une machine matérielle : scan, connexion, batterie/qualité,
//! acquisition (formes de blocs), spool, upload. Aucun cycle de vie de séance
//! — la webapp (via le backend) démarre/met en pause/arrête les acquisitions
//! en envoyant des commandes `session.*` sur le channel-layer
//! (`/ws/agent/`) que ce cœur écoute.
//!
//! Toutes les tâches d'arrière-plan (sondes, envoi outbox, flux d'événements,
//! client WebSocket) sont démarrées dans `start()` et arrêtées dans `shutdown()`.
use std::collections::HashMap;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};

use tokio::sync::{broadcast, mpsc};
use tokio::task::JoinHandle;

use crate::adapters::{DeviceManager, SensorAdapter};
use crate::acquisition::Acquisition;
use crate::agent_ws::{self, AgentWsSignal};
use crate::auth::{self, AuthSession, TokenStore};
use crate::backend::BackendClient;
use crate::config::{normalize_base_url, Settings};
use crate::error::{BackendError, ControlError};
use crate::events::{EventBus, SessionEventKind};
use crate::outbox::OutboxStore;
use crate::paths;
use crate::prep;
use crate::types::LoginState;
use crate::uploader::Uploader;

/// Vue légère de l'acquisition en cours (mise à jour en direct, lisible sans verrou).
#[derive(Debug, Clone, Default)]
struct AcquisitionView {
    session_id: Option<String>,
    device_id: Option<String>,
    state: Option<String>,
}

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
    /// Acquisition en cours (un seul à la fois).
    pub acquisition: tokio::sync::Mutex<Option<Acquisition>>,
    /// Vue légère de l'acquisition (état/séance/capteur — sans verrou acquisition).
    acquisition_view: Mutex<AcquisitionView>,
    backend_sync: Mutex<HashMap<String, BackendSyncRecord>>,
    update_info: Mutex<serde_json::Value>,
    stop_flag: Arc<AtomicBool>,
    tasks: Mutex<Vec<JoinHandle<()>>>,
    pub live_tx: Arc<Mutex<Option<broadcast::Sender<Option<crate::types::SampleFrame>>>>>,
    agent_ws_tx: Mutex<Option<mpsc::Sender<AgentWsSignal>>>,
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
            acquisition: tokio::sync::Mutex::new(None),
            acquisition_view: Mutex::new(AcquisitionView::default()),
            backend_sync: Mutex::new(HashMap::new()),
            update_info: Mutex::new(serde_json::json!({"state": "unknown", "upgrade_url": null})),
            stop_flag: Arc::new(AtomicBool::new(false)),
            tasks: Mutex::new(Vec::new()),
            live_tx: Arc::new(Mutex::new(None)),
            agent_ws_tx: Mutex::new(None),
            last_conn_state: Mutex::new("offline"),
            clock_skew_samples: Mutex::new(Vec::new()),
            clock_skew_warned: Mutex::new(false),
            sensor_connected_ever: Mutex::new(false),
            last_quality: Mutex::new(None),
        })
    }

    // -- cycle de vie ─────────────────────────────────────────────────────────

    /// Restaure la session d'authentification et lance les boucles d'envoi
    /// (sonde, outbox, événements, client WebSocket).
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
        // Client WebSocket → /ws/agent/ (le relay initie la connexion).
        // Le canal reçoit « Register » lorsqu'un capteur vient/s'enregistre.
        let (agent_tx, agent_rx) = mpsc::channel::<AgentWsSignal>(16);
        *self.agent_ws_tx.lock().unwrap() = Some(agent_tx);
        let agent_ws_core = self.clone();
        let agent_ws_stop = stop.clone();
        let agent_ws_task = tokio::spawn(async move {
            agent_ws::run(agent_ws_core, agent_ws_stop, agent_rx).await;
        });
        tasks.push(agent_ws_task);
        std::mem::drop(tasks);
    }

    /// Arrêt propre (SIGTERM/SIGINT) : vider l'outbox, **jamais** terminer.
    /// Une acquisition en cours est arrêtée (drain des blocs) mais la séance
    /// backend reste gérée par le backend — les blocs restent dans l'outbox.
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
        // 2) Acquisition en cours : arrêt borné (drain).
        {
            let mut guard = self.acquisition.lock().await;
            if let Some(mut acq) = guard.take() {
                self.acquisition_view.lock().unwrap().state = Some("stopping".to_string());
                let _ = tokio::time::timeout(std::time::Duration::from_secs(10), acq.stop()).await;
                *self.acquisition_view.lock().unwrap() = AcquisitionView::default();
            }
        }
        // 3) Tâches de fond.
        let tasks = self.tasks.lock().unwrap().drain(..).collect::<Vec<_>>();
        for task in &tasks {
            task.abort();
        }
        for task in tasks {
            let _ = task.await;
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

    /// Vue légère de l'acquisition (lecture continue, jamais bloquante).
    fn acquisition_view(&self) -> AcquisitionView {
        self.acquisition_view.lock().unwrap().clone()
    }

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
                // P07 : les bornes des lots viennent de `/protocol/`. Sans cette
                // synchro, un lot au-delà de `INGEST_MAX_BLOCKS_PER_REQUEST` du
                // backend est refusé (`400 too_many_blocks`) et l'envoi se fige.
                // Le défaut (20) reste sûr si le backend est joignable plus tard.
                self.uploader.set_max_blocks(info.max_blocks_per_request as usize);
                tracing::info!(
                    max_blocks = info.max_blocks_per_request,
                    "protocol.borne_lots_synchronisee"
                );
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

    /// Renvoie un signal au client WebSocket (enregistrement après changement
    /// de capteur — le canal peut être pleine : le signal est volontairement
    /// ignoré plutôt que bloquant).
    fn signal_agent_register(&self) {
        let tx = self.agent_ws_tx.lock().unwrap().clone();
        if let Some(tx) = tx {
            let _ = tx.try_send(AgentWsSignal::Register);
        }
    }

    // -- authentification ─────────────────────────────────────────────────────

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
        *self.login_task.lock().await = None;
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
            self.signal_agent_register();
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
        self.signal_agent_register();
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
    async fn register_sensor_device(&self, conn: &crate::types::ConnectionInfo) -> serde_json::Value {
        match self.link_backend_device(conn).await {
            Ok(link) => {
                tracing::info!(identifier = %conn.identifier, device_id = %link.device_id, "core.sensor_enregistre");
                serde_json::json!({
                    "device_id": link.device_id,
                    "device_registered": true,
                    "registration_error": null,
                    "temporary_sensor": link.temporary,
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

    /// Rattache un capteur à son `Device` du backend (P08).
    async fn link_backend_device(&self, conn: &crate::types::ConnectionInfo) -> Result<BackendLink, LinkedError> {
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
        let serial = info
            .serial_number
            .clone()
            .map(|s| s.trim().to_string())
            .unwrap_or_default();
        // Modèle temporaire sans série (P08 — capteur de test) : Device
        // enregistré sans série, jamais inventée.
        if serial.is_empty() && model.temporary {
            let link = prep::link_temporary_device(
                &self.client,
                &sensor_name,
                Some(&model.id),
            )
            .await
            .map_err(|e| LinkedError::Preparation(e.0))?;
            return Ok(BackendLink { device_id: link.device_id, temporary: true });
        }
        let serial = if serial.is_empty() {
            return Err(LinkedError::Preparation(format!(
                "Le capteur « {sensor_name} » n'expose pas de numéro de série : le Device backend n'est pas enregistré."
            )));
        } else {
            serial
        };
        let link = prep::link_device_by_serial(
            &self.client,
            &sensor_name,
            Some(&model.id),
            &serial,
        )
        .await
        .map_err(|e| LinkedError::Preparation(e.0))?;
        Ok(BackendLink { device_id: link.device_id, temporary: model.temporary })
    }

    /// Déconnecte un capteur (ou no-op si absent).
    pub async fn disconnect_sensor(&self, identifier: &str) -> Result<(), ControlError> {
        self.devices.disconnect(identifier).await.map_err(|_| ControlError::SensorNotFound(identifier.to_string()))?;
        self.forget_backend_sync(identifier);
        self.signal_agent_register();
        Ok(())
    }

    // -- cataloguing backend ───────────────────────────────────────────────────

    // (Plus de list_athletes / list_setups : la webapp pilote les séances.)

    // -- acquisition ───────────────────────────────────────────────────────────

    /// Démarre l'acquisition pour la séance backend `session_id`.
    ///
    /// Localisation : le capteur dont le Device enregistré porte `device_id`
    /// (fourni par la commande) — jamais inventé.
    pub async fn start_acquisition(&self, session_id: &str, device_id: Option<&str>) -> Result<(), String> {
        let mut guard = self.acquisition.lock().await;
        if guard.is_some() {
            return Err("une acquisition est déjà en cours".to_string());
        }
        if session_id.trim().is_empty() {
            return Err("session_id est requis".to_string());
        }
        let identifier = self.find_sensor_for_device(device_id).await?;
        let frames_rx = self.devices.take_frames(&identifier)
            .ok_or_else(|| format!("capteur « {identifier} » indisponible (non connecté)"))?;
        let events_rx = self.devices.take_events(&identifier);
        let conns = self.devices.list_connections();
        let conn = conns.into_iter().find(|c| c.identifier == identifier)
            .ok_or_else(|| format!("capteur « {identifier} » introuvable"))?;
        let info = conn.info.clone()
            .ok_or_else(|| "capteur sans informations de modèle".to_string())?;
        let effective_device_id = if let Some(did) = device_id.filter(|d| !d.trim().is_empty()) {
            did.trim().to_string()
        } else {
            let sync = self.backend_sync.lock().unwrap();
            sync.get(&identifier).and_then(|r| r.device_id.clone())
                .ok_or_else(|| "capteur non enregistré côté backend".to_string())?
        };
        let (live_tx, _rx) = broadcast::channel::<Option<crate::types::SampleFrame>>(256);
        *self.live_tx.lock().unwrap() = Some(live_tx.clone());
        let mut acq = Acquisition::new(
            session_id.to_string(),
            effective_device_id.clone(),
            identifier.clone(),
            self.bus.clone(),
            self.outbox.clone(),
            self.config.lock().unwrap().block_duration_ms,
        );
        acq.start(frames_rx, events_rx, info, Some(conn.transport), Some(live_tx.clone()))
            .await
            .map_err(|e| {
                *self.live_tx.lock().unwrap() = None;
                e
            })?;
        self.last_quality.lock().unwrap().replace((0, 0, 0));
        *self.acquisition_view.lock().unwrap() = AcquisitionView {
            session_id: Some(session_id.to_string()),
            device_id: Some(effective_device_id.clone()),
            state: Some("recording".to_string()),
        };
        *guard = Some(acq);
        Ok(())
    }

    /// Met l'acquisition en pause (frames jetées ; tampons conservés).
    pub async fn pause_acquisition(&self, session_id: &str) -> Result<(), String> {
        let mut guard = self.acquisition.lock().await;
        let acq = guard.as_mut().ok_or_else(|| "aucune acquisition en cours".to_string())?;
        if acq.session_id != session_id {
            return Err(format!("acquisition de la séance « {} », pas « {} »", acq.session_id, session_id));
        }
        acq.pause().await?;
        self.acquisition_view.lock().unwrap().state = Some("paused".to_string());
        Ok(())
    }

    /// Reprend l'acquisition (re-s'abonne au flux du capteur).
    pub async fn resume_acquisition(&self, session_id: &str) -> Result<(), String> {
        let mut guard = self.acquisition.lock().await;
        let acq = guard.as_mut().ok_or_else(|| "aucune acquisition en cours".to_string())?;
        if acq.session_id != session_id {
            return Err(format!("acquisition de la séance « {} », pas « {} »", acq.session_id, session_id));
        }
        let identifier = acq.identifier.clone();
        let frames_rx = self.devices.take_frames(&identifier)
            .ok_or_else(|| format!("capteur « {identifier} » indisponible (non connecté)"))?;
        acq.resume(frames_rx)?;
        self.acquisition_view.lock().unwrap().state = Some("recording".to_string());
        Ok(())
    }

    /// Arrête l'acquisition (drain des blocs, outbox intacte). Le backend
    /// complète la séance lui-même ensuite.
    pub async fn stop_acquisition(&self, session_id: &str, reason: Option<&str>) -> Result<crate::acquisition::StopOutcome, String> {
        let mut guard = self.acquisition.lock().await;
        let acq = guard.as_mut().ok_or_else(|| "aucune acquisition en cours".to_string())?;
        if acq.session_id != session_id {
            return Err(format!("acquisition de la séance « {} », pas « {} »", acq.session_id, session_id));
        }
        if reason == Some("cancel") {
            // Raison informative : idempotent — logout côté relay est
            // toujours le même drain.
            tracing::info!(session_id = %session_id, "acquisition.stop_cancel");
        }
        self.acquisition_view.lock().unwrap().state = Some("stopping".to_string());
        let outcome = acq.stop().await;
        *guard = None;
        *self.live_tx.lock().unwrap() = None;
        self.last_quality.lock().unwrap().replace((0, 0, 0));
        *self.acquisition_view.lock().unwrap() = AcquisitionView::default();
        Ok(outcome)
    }

    /// Identifiant du capteur associé au Device backend `device_id` (fourni
    /// par la commande) — ou par la synchro locale si absent.
    async fn find_sensor_for_device(&self, device_id: Option<&str>) -> Result<String, String> {
        let conns = self.devices.list_connections();
        let sync = self.backend_sync.lock().unwrap();
        if let Some(did) = device_id.filter(|d| !d.trim().is_empty()) {
            for conn in &conns {
                let record = sync.get(&conn.identifier);
                if record.and_then(|r| r.device_id.as_deref()) == Some(did.trim()) {
                    return Ok(conn.identifier.clone());
                }
            }
            return Err(format!("aucun capteur connecté ne possède le Device backend « {did} »"));
        }
        // Sans device_id : la synchro locale sert de référence (1 seul capteur
        // enregistré).
        let synced: Vec<(&String, &BackendSyncRecord)> = conns.iter()
            .filter_map(|c| sync.get(&c.identifier).map(|r| (&c.identifier, r)))
            .collect();
        if synced.is_empty() {
            return Err("aucun capteur connecté".to_string());
        }
        if synced.len() > 1 {
            return Err("plusieurs capteurs connectés : device_id requis".to_string());
        }
        let (identifier, record) = synced[0];
        if !record.synced {
            return Err(format!("capteur « {identifier} » non enregistré côté backend"));
        }
        Ok(identifier.clone())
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
            "agent_heartbeat_ms": config.agent_heartbeat_ms,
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
        agent_heartbeat_ms: Option<u64>,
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
        if let Some(v) = agent_heartbeat_ms {
            if v < 250 {
                return Err(ControlError::BadRequest("agent_heartbeat_ms doit être >= 250".to_string()));
            }
            new_config.agent_heartbeat_ms = v;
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
        let view = self.acquisition_view();
        let acquisition = view.session_id.as_ref().map(|sid| {
            let quality = self.acquisition.try_lock().ok().and_then(|g| g.as_ref().and_then(|a| a.pipeline.as_ref().map(|p| p.quality.lock().unwrap().clone()))).map(|report| {
                serde_json::json!({
                    "frames_received": report.frames_received,
                    "samples_received": report.samples_received,
                    "samples_emitted": report.samples_emitted,
                    "dropped_samples": report.dropped_samples_by_cause,
                    "measured_frequency_hz": report.measured_frequency_hz,
                })
            });
            serde_json::json!({
                "state": view.state.as_deref().unwrap_or("idle"),
                "session_id": sid,
                "device_id": view.device_id.as_deref().unwrap_or(""),
                "quality": quality,
            })
        });
        let skew = self.clock_skew_ms();
        if let Some(s) = skew {
            self.metrics_gauge("clock_skew_ms", s);
        }
        let outbox_stats = self.outbox_stats();
        self.metrics_gauge(
            "outbox_depth",
            outbox_stats["pending_blocks"].as_f64().unwrap_or(0.0) + outbox_stats["inflight_blocks"].as_f64().unwrap_or(0.0),
        );
        {
            let guard = self.acquisition.try_lock().ok();
            self.fold_session_quality(guard.as_ref().and_then(|g| g.as_ref()));
        }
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
            "acquisition": acquisition,
            "outbox": outbox_stats,
            "metrics": self.metrics_snapshot(),
        })
    }

    /// Ajoute la progression de l'acquisition en cours aux compteurs du daemon.
    fn fold_session_quality(&self, acq: Option<&Acquisition>) {
        let Some(acq) = acq else { return };
        let Some(pipeline) = &acq.pipeline else { return };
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

    /// Liveness : flux live actif (acquisition en cours).
    pub fn live_active(&self) -> bool {
        self.live_tx.lock().unwrap().is_some()
    }

    /// Abonne un client au flux live (WebSocket).
    pub fn live_subscribe(&self) -> Option<tokio::sync::broadcast::Receiver<Option<crate::types::SampleFrame>>> {
        self.live_tx.lock().unwrap().as_ref().map(|tx| tx.subscribe())
    }

    /// Dernier passage d'envoi (alerte transitoire).
    pub fn last_upload_alert(&self, message: &str) {
        self.emit_alert("upload", message);
    }

    // -- client WebSocket (P19) ───────────────────────────────────────────────

    /// Vrai si un access token valide est présent (auth connectée).
    pub fn auth_logged_in(&self) -> bool {
        self.auth.lock().unwrap().logged_in()
    }

    /// Jeton d'accès employé pour `agent.register`/`agent.status`.
    pub fn ws_access_token(&self) -> Option<String> {
        self.auth.lock().unwrap().pair().map(|p| p.access.clone())
    }

    /// URL WebSocket du endpoint (`wss://` si https, `ws://` sinon).
    pub fn ws_url(&self) -> String {
        let base = self.config.lock().unwrap().api_base_url.clone();
        agent_ws::ws_url_for(&base)
    }

    /// Intervalle de battement configuré (ms).
    pub fn heartbeat_interval(&self) -> std::time::Duration {
        let ms = self.config.lock().unwrap().agent_heartbeat_ms;
        std::time::Duration::from_millis(ms.max(250))
    }

    /// Rafraîchit proactivement le jeton d'accès si proche de l'expiration.
    pub async fn refresh_access_token(&self) -> Result<(), String> {
        let pair = {
            let auth = self.auth.lock().unwrap();
            auth.pair().map(|p| p.clone())
        };
        let Some(pair) = pair else {
            return Err("non connecté".to_string());
        };
        if !jwt_is_expiring(&pair.access, 60) {
            return Ok(());
        }
        let http = reqwest::Client::new();
        let base = self.config.lock().unwrap().api_base_url.clone();
        let new_pair = auth::refresh_tokens(&http, &base, &pair.refresh)
            .await
            .map_err(|e| e.to_string())?;
        self.auth.lock().unwrap().set_pair(new_pair).map_err(|e| e)
    }

    /// Message `agent.register` (libellé + capteurs connectés).
    pub fn build_register_message(&self) -> serde_json::Value {
        self.agent_devices_json().map(|devices| {
            serde_json::json!({
                "type": "agent.register",
                "relay_label": "sensor-relay",
                "devices": devices,
            })
        }).unwrap_or_else(|_| serde_json::json!({
            "type": "agent.register",
            "relay_label": "sensor-relay",
            "devices": [],
        }))
    }

    /// Message `agent.status` (battement — état de chaque capteur connecté).
    pub fn build_status_message(&self) -> serde_json::Value {
        let view = self.acquisition_view();
        let acquisition = view.session_id.clone();
        serde_json::json!({
            "type": "agent.status",
            "devices": self.agent_devices_json().unwrap_or_default(),
            "session": acquisition.map(|sid| serde_json::json!({"session_id": sid})),
        })
    }

    /// Entrées `agent.status`/`agent.register` — capteurs connectés enregistrés.
    fn agent_devices_json(&self) -> Result<Vec<serde_json::Value>, String> {
        let conns = self.devices.list_connections();
        let sync = self.backend_sync.lock().unwrap();
        let view = self.acquisition_view();
        let acquisition_state = view.state.clone();
        let acquisition_device = view.device_id.clone();
        let mut out = Vec::new();
        for conn in conns {
            let record = sync.get(&conn.identifier);
            let device_id = match record.and_then(|r| r.device_id.clone()) {
                Some(id) if !id.is_empty() => id,
                _ => continue, // capteur non enregistré : rien à signaler (honnête)
            };
            let is_acquisition_device = acquisition_device.as_deref() == Some(device_id.as_str());
            let quality = if is_acquisition_device {
                self.acquisition.try_lock().ok()
                    .and_then(|g| g.as_ref().and_then(|a| a.pipeline.as_ref().map(|p| p.quality.lock().unwrap().clone())))
                    .map(|report| serde_json::json!({
                        "frames": report.frames_received,
                        "samples": report.samples_received,
                        "rate_hz": report.measured_frequency_hz,
                    }))
            } else {
                None
            };
            // Vue de qualité même si le verrou acquisition est tenu (pause/stop) : on la lit via le view seulement.
            out.push(serde_json::json!({
                "device_id": device_id,
                "identifier": conn.identifier,
                "connected": true,
                // Batterie lue à la connexion (BAS) — null tant que non lue.
                "battery_level": conn.info.as_ref().and_then(|i| i.battery_percent),
                "quality": quality,
                "acquisition_state": if is_acquisition_device { acquisition_state.clone() } else { Some("idle".to_string()) },
                "session_id": if is_acquisition_device { view.session_id.clone() } else { None },
            }));
        }
        Ok(out)
    }
}

/// Decode l'exp d'un JWT (payload partie « base64url ») — SANS vérifier la
/// signature (le backend vérifie à l'authentification).
fn jwt_is_expiring(token: &str, within_seconds: i64) -> bool {
    fn jwt_exp_seconds(token: &str) -> Option<i64> {
        let parts: Vec<&str> = token.split('.').collect();
        if parts.len() != 3 {
            return None;
        }
        use base64::Engine;
        let payload = base64::engine::general_purpose::URL_SAFE_NO_PAD.decode(parts[1]).ok()?;
        let json: serde_json::Value = serde_json::from_slice(&payload).ok()?;
        json.get("exp").and_then(|v| v.as_i64()).or_else(|| json.get("exp").and_then(|v| v.as_str().and_then(|s| s.parse::<i64>().ok())))
    }
    let Some(exp) = jwt_exp_seconds(token) else { return false };
    let now = chrono::Utc::now().timestamp();
    exp - now <= within_seconds
}

// -- types internes ────────────────────────────────────────────────────────────

use crate::types::ConnectionInfo;

/// Résultat de l'enregistrement d'un capteur côté backend (P08).
#[derive(Debug, Clone)]
struct BackendLink {
    device_id: String,
    /// Vrai si le modèle du capteur est explicitement marqué temporaire.
    temporary: bool,
}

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
                queue = core.bus.subscribe();
            }
            Err(_) => continue, // heartbeat
        }
        if stop.load(Ordering::SeqCst) {
            return;
        }
    }
}
