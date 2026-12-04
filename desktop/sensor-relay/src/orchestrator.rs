//! Cycle de vie d'une séance active (P08/P09/P10).
//!
//! Fidèle au contrat : `created → recording → completing → done`.
//!
//! Flux : le canal de frames du capteur alimente le pipeline ; la production de
//! blocs est consommée par une tâche d'écriture outbox. L'arrêt propre (stop /
//! suspend / cancel) passe par le flag `stop` du capteur : le pipeline voit la
//! fin du flux, vide son tampon, la production s'arrête, le writer drain puis
//! l'outbox est vidé.
use std::sync::Arc;

use tokio::sync::broadcast;
use tokio::sync::mpsc;

use crate::events::{EventBus, SessionEventKind};
use crate::pipeline::RecordingPipeline;
use crate::types::{SessionState, StopOutcome};

/// Options de création de séance.
#[derive(Debug, Clone)]
pub struct StartOptions {
    pub athlete_id: String,
    pub session_type: String, // "training" | "calibration" | "test"
    pub setup_id: Option<String>,
    pub calibration_type: Option<String>,
    pub device_ids: Vec<String>,
    /// Modèle temporaire (P08 — capteur de test) : séance sans Device
    /// enregistré — aucune liaison Device, aucun bloc envoyé au backend.
    /// Les blocs restent dans le spool local et l'absence de Device est
    /// rapportée honnêtement à l'utilisateur.
    pub temporary_sensor: bool,
}

/// Gestionnaire de cycle de vie de séance.
pub struct SessionOrchestrator {
    pub local_id: String,
    pub state: SessionState,
    pub backend_session_id: Option<String>,
    pub session_type: Option<String>,
    pub athlete_id: Option<String>,
    pub pipeline: Option<Arc<RecordingPipeline>>,
    pub pump_task: Option<tokio::task::JoinHandle<()>>,
    pub block_task: Option<tokio::task::JoinHandle<()>>,
    pub writer_task: Option<tokio::task::JoinHandle<()>>,
    pub events_task: Option<tokio::task::JoinHandle<()>>,
    pub bus: Arc<EventBus>,
    pub outbox: Arc<crate::outbox::OutboxStore>,
    pub client: Arc<crate::backend::BackendClient>,
    pub uploader: Arc<crate::uploader::Uploader>,
    /// Modèle temporaire (P08) : aucun bloc n'est envoyé au backend.
    pub temporary_sensor: bool,
}

impl SessionOrchestrator {
    pub fn new(
        local_id: String,
        bus: Arc<EventBus>,
        outbox: Arc<crate::outbox::OutboxStore>,
        client: Arc<crate::backend::BackendClient>,
        uploader: Arc<crate::uploader::Uploader>,
    ) -> Self {
        Self {
            local_id,
            state: SessionState::Preparing,
            backend_session_id: None,
            session_type: None,
            athlete_id: None,
            pipeline: None,
            pump_task: None,
            block_task: None,
            writer_task: None,
            events_task: None,
            bus,
            outbox,
            client,
            uploader,
            temporary_sensor: false,
        }
    }

    /// Crée la séance backend puis démarre la capture.
    pub async fn start(
        &mut self,
        options: StartOptions,
        mut frames_rx: broadcast::Receiver<crate::types::SampleFrame>,
        events_rx: Option<broadcast::Receiver<crate::types::AdapterEvent>>,
        sensor_info: crate::types::SensorInfo,
        connection_type: Option<crate::types::TransportType>,
        live_tx: Option<broadcast::Sender<Option<crate::types::SampleFrame>>>,
        block_duration_ms: u64,
    ) -> Result<(), String> {
        // 1) Création backend.
        let mut payload = serde_json::json!({
            "session_type": options.session_type,
            "athlete": options.athlete_id,
        });
        if let Some(setup_id) = &options.setup_id {
            payload["setup"] = serde_json::Value::String(setup_id.clone());
            if let Some(ct) = &options.calibration_type {
                payload["calibration_type"] = serde_json::Value::String(ct.clone());
            }
        } else {
            self.bus.publish(
                SessionEventKind::Alert,
                Some(&self.local_id),
                serde_json::json!({
                    "message": "Séance sans placement déclaré (setup_not_declared).",
                    "code": "setup_not_declared",
                }),
            );
        }

        self.temporary_sensor = options.temporary_sensor;

        let session = self.client.create_session(payload).await.map_err(|e| e.to_string())?;

        if options.temporary_sensor {
            self.bus.publish(
                SessionEventKind::Alert,
                Some(&self.local_id),
                serde_json::json!({
                    "message": "Capteur temporaire — aucun Device backend enregistré. Les blocs restent dans le spool local et ne sont pas envoyés au backend.",
                    "code": "temporary_sensor_not_uploaded",
                }),
            );
        }

        // 2) Rattacher les capteurs (contrat strict : {device, role}).
        if !options.device_ids.is_empty() {
            let devices: Vec<serde_json::Value> = options
                .device_ids
                .iter()
                .map(|id| serde_json::json!({"device": id, "role": "primary"}))
                .collect();
            self.client
                .replace_session_devices(&session.id, &devices)
                .await
                .map_err(|e| format!("Liaison du capteur : {e}"))?;
        }

        // 3) Démarrer la séance côté backend.
        self.client.start_session(&session.id).await.map_err(|e| e.to_string())?;

        // 4) État.
        self.backend_session_id = Some(session.id.clone());
        self.session_type = Some(options.session_type.clone());
        self.athlete_id = Some(options.athlete_id.clone());
        self.transition(SessionState::Ready).await;

        // 5) Pipeline.
        let pipeline = Arc::new(RecordingPipeline::new(
            crate::pipeline::PipelineConfig {
                session_id: session.id.clone(),
                device_id: options.device_ids.first().cloned().unwrap_or_default(),
                sensor_info: sensor_info.clone(),
                connection_type,
                block_duration_ms,
            },
            Arc::new(std::sync::Mutex::new(0i64)),
        ));
        // Initialise le compteur de séquence depuis l'outbox (prioritaire).
        {
            let sid = session.id.clone();
            let dev = options.device_ids.first().cloned().unwrap_or_default();
            if let Ok(Some(seq)) = self.outbox.load_sequence(&sid, &dev, "emg_raw") {
                *pipeline.sequence().lock().unwrap() = seq + 1;
            }
        }
        let (sink_handle, mut sink_rx) = pipeline.sink();
        let outbox = self.outbox.clone();
        let writer_task = tokio::spawn(async move {
            while let Some(block) = sink_rx.recv().await {
                let json = serde_json::to_string(&block).unwrap_or_else(|_| "{}".to_string());
                let mut encoder = flate2::write::GzEncoder::new(Vec::new(), flate2::Compression::default());
                use std::io::Write;
                if encoder.write_all(json.as_bytes()).is_err() {
                    continue;
                }
                let gz = match encoder.finish() {
                    Ok(b) => b,
                    Err(_) => continue,
                };
                let n_samples: i64 = block.channels.first().map(|c| c.samples.len() as i64).unwrap_or(0);
                let sid = block.session_id.clone();
                let did = block.device_id.clone();
                let dt = block.data_type.clone();
                let seq = block.sequence_number;
                let outbox = outbox.clone();
                let _ = tokio::task::spawn_blocking(move || {
                    let _ = outbox.enqueue(&sid, &did, &dt, seq, &gz, n_samples);
                })
                .await;
            }
        });

        // 6) Poignée : pompe les trames capteur → pipeline (+ live queue optionnelle).
        let (pipe_tx, pipe_rx) = mpsc::channel::<crate::types::SampleFrame>(128);
        let pump_task = tokio::spawn(async move {
            loop {
                match frames_rx.recv().await {
                    Ok(frame) => {
                        if let Some(tx) = &live_tx {
                            let _ = tx.send(Some(frame.clone()));
                        }
                        if pipe_tx.send(frame).await.is_err() {
                            break;
                        }
                    }
                    Err(broadcast::error::RecvError::Lagged(_)) => continue,
                    Err(broadcast::error::RecvError::Closed) => break,
                }
            }
        });

        let pipeline_start = pipeline.clone();
        let block_task = pipeline_start.start(pipe_rx, sink_handle);

        // Surveillance capteur (désactivation). Optionnel.
        if let Some(mut events_rx_inner) = events_rx {
            let bus = self.bus.clone();
            let local_id = self.local_id.clone();
            let events_task = tokio::spawn(async move {
                loop {
                    match events_rx_inner.recv().await {
                        Ok(event) => {
                            use crate::types::AdapterEventKind;
                            match event.kind {
                                AdapterEventKind::Connected => {
                                    bus.publish(SessionEventKind::SensorConnected, Some(&local_id), serde_json::json!({}));
                                }
                                AdapterEventKind::Disconnected => {
                                    bus.publish(SessionEventKind::SensorDisconnected, Some(&local_id), serde_json::json!({}));
                                }
                                _ => {}
                            }
                        }
                        Err(broadcast::error::RecvError::Lagged(_)) => continue,
                        Err(broadcast::error::RecvError::Closed) => break,
                    }
                }
            });
            self.events_task = Some(events_task);
        }

        self.pipeline = Some(pipeline);
        self.pump_task = Some(pump_task);
        self.block_task = Some(block_task);
        self.writer_task = Some(writer_task);
        self.transition(SessionState::Recording).await;
        self.bus.publish(SessionEventKind::StateChanged, Some(&self.local_id), serde_json::json!({"state": "recording"}));
        Ok(())
    }

    /// Restauration d'une séance récupérable depuis le disque (sans pipeline).
    pub fn set_recovered(&mut self, server_id: Option<&str>) {
        if let Some(sid) = server_id {
            self.backend_session_id = Some(sid.to_string());
        }
    }

    /// Renseigne l'état restauré (ne persiste pas — les données sont déjà en place).
    pub fn set_state_recovered(&mut self, state: SessionState) {
        self.state = state;
    }

    /// Transition d'état persistée.
    pub async fn transition(&mut self, state: SessionState) {
        self.state = state;
        self.bus.publish(
            SessionEventKind::StateChanged,
            Some(&self.local_id),
            serde_json::json!({"state": state.to_string()}),
        );
        let _ = tokio::task::spawn_blocking({
            let outbox = self.outbox.clone();
            let local_id = self.local_id.clone();
            let server_id = self.backend_session_id.clone();
            let athlete_id = self.athlete_id.clone();
            let state_str = state.to_string();
            move || outbox.upsert_local_session(&local_id, server_id.as_deref(), athlete_id.as_deref(), Some(&state_str))
        })
        .await;
    }

    /// Attend que la production s'arrête (flux fermé + flush).
    async fn await_pipeline(&mut self) {
        // 1) Le pump s'arrête (≤ ~100 ms).
        if let Some(task) = self.pump_task.take() {
            let _ = task.await;
        }
        // 2) Le pipeline se termine quand le canal des trames se ferme.
        if let Some(task) = self.block_task.take() {
            let _ = task.await;
        }
        // 3) Le writer lit jusqu'à fin du canal des blocs.
        if let Some(task) = self.writer_task.take() {
            let _ = task.await;
        }
    }

    /// Arrêt normal : flux fermé, buffer vidé, accusés, ``complete``.
    pub async fn stop(&mut self) -> StopOutcome {
        self.request_stop();
        self.await_pipeline().await;
        self.transition(SessionState::Stopping).await;
        self.flush_and_complete().await
    }

    /// Arrêt propre du processus en cours d'enregistrement (SIGTERM).
    pub async fn suspend(&mut self) {
        self.request_stop();
        self.await_pipeline().await;
    }

    /// Annulation locale (+ ``cancel`` backend si joignable).
    pub async fn cancel(&mut self) -> SessionState {
        self.request_stop();
        self.await_pipeline().await;
        if let Some(sid) = &self.backend_session_id {
            let _ = self.client.cancel_session(sid).await;
        }
        self.transition(SessionState::Cancelled).await;
        SessionState::Cancelled
    }

    /// Fin forcée : perte déclarée pour les blocs non envoyés, séance terminée.
    pub async fn force_finish(&mut self) -> StopOutcome {
        self.request_stop();
        self.await_pipeline().await;
        if let Some(sid) = &self.backend_session_id {
            if self.temporary_sensor {
                // Modèle temporaire (P08) : les blocs restent dans le spool local,
                // aucun rejet n'est déclaré (aucune perte).
                return self.flush_and_complete().await;
            }
            let uploadable = tokio::task::spawn_blocking({
                let outbox = self.outbox.clone();
                let sid = sid.clone();
                move || outbox.has_uploadable_blocks(&sid)
            })
            .await;
            if matches!(uploadable, Ok(Ok(false))) {
                return self.flush_and_complete().await;
            }
            let lost = tokio::task::spawn_blocking({
                let outbox = self.outbox.clone();
                let sid = sid.clone();
                move || outbox.reject_session(&sid, "forced_finish")
            })
            .await
            .ok()
            .and_then(|r| r.ok())
            .unwrap_or(0);
            if lost > 0 {
                self.bus.publish(
                    SessionEventKind::Alert,
                    Some(&self.local_id),
                    serde_json::json!({
                        "message": format!("Fin forcée : {lost} bloc(s) non envoyé(s), perte déclarée."),
                        "code": "forced_finish",
                        "lost_blocks": lost,
                    }),
                );
            }
        }
        self.complete_session().await
    }

    /// Reprise après crash en recording : vidage sans reprise du flux.
    pub async fn finish_after_crash(&mut self) -> StopOutcome {
        self.request_stop();
        self.await_pipeline().await;
        self.transition(SessionState::Stopping).await;
        self.transition(SessionState::Flushing).await;
        self.flush_and_complete().await
    }

    /// Reprise de la complétion (état flushing/completing persisté).
    pub async fn resume_completion(&mut self) -> StopOutcome {
        self.flush_and_complete().await
    }

    /// Ajouter un marqueur. Retourne l'offset en millisecondes.
    pub async fn add_marker(&self, kind: &str, text: Option<&str>) -> Result<u64, MarkerError> {
        if !crate::types::MARKER_KINDS.contains(&kind) {
            return Err(MarkerError::UnknownKind(kind.to_string()));
        }
        if !matches!(self.state, SessionState::Recording | SessionState::NeedsAttention) {
            return Err(MarkerError::NotRecording);
        }
        let Some(pipeline) = &self.pipeline else {
            return Err(MarkerError::NotRecording);
        };
        let offset_ms = (pipeline.primary_clock().elapsed_seconds() * 1000.0) as u64;
        let Some(sid) = &self.backend_session_id else {
            return Err(MarkerError::NoBackendSession);
        };
        let payload = serde_json::json!({"kind": kind, "text": text, "offset_ms": offset_ms}).to_string();
        let _ = tokio::task::spawn_blocking({
            let outbox = self.outbox.clone();
            let sid = sid.clone();
            move || outbox.enqueue_annotation(&sid, &payload)
        })
        .await;
        self.bus.publish(
            SessionEventKind::MarkerAdded,
            Some(&self.local_id),
            serde_json::json!({"marker_kind": kind, "offset_ms": offset_ms}),
        );
        Ok(offset_ms)
    }

    fn request_stop(&self) {
        if let Some(task) = &self.pump_task {
            task.abort();
        }
    }

    async fn flush_and_complete(&mut self) -> StopOutcome {
        let Some(sid) = &self.backend_session_id else {
            return StopOutcome {
                state: SessionState::Done,
                completed: false,
                offline: true,
                deadline_reached: false,
                unsent_blocks: 0,
            };
        };
        let sid = sid.clone();
        // Modèle temporaire (P08) : aucun bloc n'est envoyé au backend —
        // pas de boucle d'attente. Les blocs restent dans le spool local et
        // leur nombre est rapporté honnêtement dans ``unsent_blocks``.
        let uploadable = tokio::task::spawn_blocking({
            let outbox = self.outbox.clone();
            let sid = sid.clone();
            move || outbox.has_uploadable_blocks(&sid)
        })
        .await;
        let temporary = self.temporary_sensor || matches!(uploadable, Ok(Ok(false)));
        if temporary {
            let pending = tokio::task::spawn_blocking({
                let outbox = self.outbox.clone();
                let sid = sid.clone();
                move || outbox.pending_stats(Some(&sid))
            })
            .await
            .ok()
            .and_then(|r| r.ok())
            .map(|s| s.pending_blocks + s.inflight_blocks)
            .unwrap_or(0);
            let mut outcome = self.complete_session().await;
            outcome.unsent_blocks = pending;
            return outcome;
        }
        // Attend jusqu'à 300 s que les blocs partent (boucle bornée).
        let deadline = std::time::Instant::now() + std::time::Duration::from_secs(300);
        loop {
            let stats = tokio::task::spawn_blocking({
                let outbox = self.outbox.clone();
                let sid = sid.clone();
                move || outbox.pending_stats(Some(&sid))
            })
            .await
            .ok()
            .and_then(|r| r.ok());
            let remaining = stats
                .as_ref()
                .map(|s| s.pending_blocks + s.inflight_blocks)
                .unwrap_or(0);
            if remaining == 0 {
                break;
            }
            let _ = self.uploader.pump_session(&sid).await;
            if std::time::Instant::now() >= deadline {
                self.state = SessionState::Flushing;
                return StopOutcome {
                    state: SessionState::Flushing,
                    completed: false,
                    offline: false,
                    deadline_reached: true,
                    unsent_blocks: remaining,
                };
            }
            tokio::time::sleep(std::time::Duration::from_millis(50)).await;
        }
        self.complete_session().await
    }

    async fn complete_session(&mut self) -> StopOutcome {
        let Some(sid) = &self.backend_session_id else {
            return StopOutcome {
                state: SessionState::Done,
                completed: false,
                offline: true,
                deadline_reached: false,
                unsent_blocks: 0,
            };
        };
        let sid = sid.clone();
        // Conforme : uniquement si tout est acquitté, on complète.
        match self.client.complete_session(&sid).await {
            Ok(_) => {
                self.state = SessionState::Done;
                let _ = tokio::task::spawn_blocking({
                    let outbox = self.outbox.clone();
                    let sid = sid.clone();
                    move || outbox.purge_acked(&sid)
                })
                .await;
                let _ = tokio::task::spawn_blocking({
                    let outbox = self.outbox.clone();
                    let local_id = self.local_id.clone();
                    let sid = sid.clone();
                    move || outbox.upsert_local_session(&local_id, Some(&sid), None, Some("done"))
                })
                .await;
                self.bus.publish(SessionEventKind::StateChanged, Some(&self.local_id), serde_json::json!({"state": "done"}));
                StopOutcome {
                    state: SessionState::Done,
                    completed: true,
                    offline: false,
                    deadline_reached: false,
                    unsent_blocks: 0,
                }
            }
            Err(e) => {
                self.state = SessionState::Completing;
                tracing::warn!(error = %e, "orchestrator.completing_offline");
                self.bus.publish(
                    SessionEventKind::Alert,
                    Some(&self.local_id),
                    serde_json::json!({
                        "message": "Réseau indisponible en fin de séance : complétion reportée.",
                        "code": "completing_offline",
                    }),
                );
                StopOutcome {
                    state: SessionState::Completing,
                    completed: false,
                    offline: true,
                    deadline_reached: false,
                    unsent_blocks: 0,
                }
            }
        }
    }
}

#[derive(Debug, thiserror::Error)]
pub enum MarkerError {
    #[error("Type de marqueur inconnu : {0}")]
    UnknownKind(String),
    #[error("Marqueur possible uniquement pendant l'enregistrement")]
    NotRecording,
    #[error("Séance backend inconnue")]
    NoBackendSession,
}
