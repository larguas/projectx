//! Acquisition locale (P19) : capteur connecté → blocs → outbox.
//!
//! Le relay est une machine matérielle : il ne crée ni ne démarre ni ne
//! termine de séance (la webapp, via le backend, pilote tout). Il n'a qu'à :
//!
//! - prendre la main sur un capteur connecté ([`Acquisition::start`]) ;
//! - gérer la pause ([`Acquisition::pause`]/[`Acquisition::resume`]) — la
//!   pompe est abandonnée et les frames sont jetées, les tampons du pipeline
//!   persistent ;
//! - s'arrêter proprement ([`Acquisition::stop`]) — le pipeline est vidé et
//!   l'outbox drainée, délai borné ;
//! - rapporter son état via le battement `agent.status`.
//!
//! Aucun appel réseau de séance : la séance est créée/démarrée côté backend
//! avant l'envoi de la commande. Le pipeline reçoit l'id backend de la séance.
use std::sync::Arc;

use tokio::sync::broadcast;
use tokio::sync::mpsc;

use crate::events::{EventBus, SessionEventKind};
use crate::outbox::OutboxStore;
use crate::pipeline::{PipelineConfig, RecordingPipeline};
use crate::types::{AdapterEvent, ChannelSpec, SampleFrame, SensorInfo, TransportType};

/// Data types uniques (dans l'ordre d'apparition) des canaux déclarés.
fn unique_data_types(channels: &[ChannelSpec]) -> Vec<String> {
    let mut out: Vec<String> = Vec::new();
    for channel in channels {
        let data_type = channel.data_type.to_string();
        if !out.contains(&data_type) {
            out.push(data_type);
        }
    }
    out
}

/// États de l'acquisition (reflétés dans `agent.status`).
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum AcquisitionState {
    /// Aucune acquisition (aucune commande en cours).
    Idle,
    /// Capture active.
    Recording,
    /// Capture en pause : frames jetées, tampons conservés.
    Paused,
    /// Arrêt en cours (drain des blocs).
    Stopping,
}

impl AcquisitionState {
    pub fn as_str(&self) -> &'static str {
        match self {
            AcquisitionState::Idle => "idle",
            AcquisitionState::Recording => "recording",
            AcquisitionState::Paused => "paused",
            AcquisitionState::Stopping => "stopping",
        }
    }
}

impl std::fmt::Display for AcquisitionState {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        write!(f, "{}", self.as_str())
    }
}

/// Résultat de la commande `session.stop`.
#[derive(Debug, Clone)]
pub struct StopOutcome {
    pub state: AcquisitionState,
    pub pending_blocks: u32,
}

/// Acquisition en cours (ou proscrite).
pub struct Acquisition {
    pub session_id: String,
    pub device_id: String,
    /// Identifiant BLE du capteur (pour re-s'abonner au reprise).
    pub identifier: String,
    pub state: AcquisitionState,
    pub pipeline: Option<Arc<RecordingPipeline>>,
    pub pump_task: Option<tokio::task::JoinHandle<()>>,
    pub block_task: Option<tokio::task::JoinHandle<()>>,
    pub writer_task: Option<tokio::task::JoinHandle<()>>,
    pub events_task: Option<tokio::task::JoinHandle<()>>,
    pub bus: Arc<EventBus>,
    pub outbox: Arc<OutboxStore>,
    /// Casque live (optionnel) — utilisé par /v1/live.
    pub live_tx: Option<broadcast::Sender<Option<SampleFrame>>>,
    /// Sender vers le block task — abandonné à la pause (fermeture du pipe →
    /// flush du tampon partiel + fin du block task), recréé à la reprise.
    pipe_tx: Option<mpsc::Sender<SampleFrame>>,
    /// Transmetteur vers l'outbox — conservé pour la reprise : un block task
    /// frais s'en abonne (le writer outbox relit les blocs continu).
    sink: Option<crate::pipeline::SinkHandle>,
    /// Durée d'un bloc en ms (retenue pour les reprises).
    block_duration_ms: u64,
}

impl Default for StopOutcome {
    fn default() -> Self {
        Self { state: AcquisitionState::Idle, pending_blocks: 0 }
    }
}

impl Acquisition {
    pub fn new(
        session_id: String,
        device_id: String,
        identifier: String,
        bus: Arc<EventBus>,
        outbox: Arc<OutboxStore>,
        block_duration_ms: u64,
    ) -> Self {
        Self {
            session_id,
            device_id,
            identifier,
            state: AcquisitionState::Idle,
            pipeline: None,
            pump_task: None,
            block_task: None,
            writer_task: None,
            events_task: None,
            bus,
            outbox,
            live_tx: None,
            pipe_tx: None,
            sink: None,
            block_duration_ms,
        }
    }

    /// Lance la capture pour la séance backend `session_id`.
    pub async fn start(
        &mut self,
        frames_rx: broadcast::Receiver<SampleFrame>,
        events_rx: Option<broadcast::Receiver<AdapterEvent>>,
        sensor_info: SensorInfo,
        connection_type: Option<TransportType>,
        live_tx: Option<broadcast::Sender<Option<SampleFrame>>>,
    ) -> Result<(), String> {
        if self.state != AcquisitionState::Idle {
            return Err(format!("acquisition déjà en cours (état « {} »)", self.state));
        }
        // Pipeline (compteur de séquence initialisé depuis l'outbox).
        let pipeline = Arc::new(RecordingPipeline::new(PipelineConfig {
            session_id: self.session_id.clone(),
            device_id: self.device_id.clone(),
            sensor_info: sensor_info.clone(),
            connection_type,
            block_duration_ms: self.block_duration_ms,
        }));
        {
            // Séquence par data_type (PROTOCOL.md §7) : reprise de séance pour
            // chaque flux déclaré (MyoX : emg_raw + imu_accel + imu_gyro).
            let sid = self.session_id.clone();
            let dev = self.device_id.clone();
            let outbox = self.outbox.clone();
            let mut initial = std::collections::HashMap::new();
            for data_type in unique_data_types(&sensor_info.channels) {
                if let Ok(Some(seq)) = outbox.load_sequence(&sid, &dev, &data_type) {
                    initial.insert(data_type, seq + 1);
                }
            }
            *pipeline.sequence().lock().unwrap() = initial;
        }
        let (sink_handle, mut sink_rx) = pipeline.sink();
        self.sink = Some(sink_handle.clone());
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
        self.writer_task = Some(writer_task);

        // Pompe : capteur → pipeline (et casque live).
        let (pipe_tx, pipe_rx) = mpsc::channel::<SampleFrame>(128);
        self.pipe_tx = Some(pipe_tx.clone());
        self.live_tx = live_tx.clone();
        self._spawn_pump(frames_rx, pipe_tx, live_tx.clone());

        let pipeline_start = pipeline.clone();
        let block_task = pipeline_start.start(pipe_rx, sink_handle);
        self.block_task = Some(block_task);
        self.pipeline = Some(pipeline);
        self.state = AcquisitionState::Recording;

        // Surveillance des événements capteur (connexion/déconnexion).
        if let Some(mut events_rx_inner) = events_rx {
            let bus = self.bus.clone();
            let session_id = self.session_id.clone();
            let events_task = tokio::spawn(async move {
                loop {
                    match events_rx_inner.recv().await {
                        Ok(event) => {
                            use crate::types::AdapterEventKind;
                            let session_id = session_id.clone();
                            match event.kind {
                                AdapterEventKind::Connected => {
                                    bus.publish(SessionEventKind::SensorConnected, Some(&session_id), serde_json::json!({}));
                                }
                                AdapterEventKind::Disconnected => {
                                    bus.publish(SessionEventKind::SensorDisconnected, Some(&session_id), serde_json::json!({}));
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
        self.bus.publish(
            SessionEventKind::StateChanged,
            Some(&self.session_id),
            serde_json::json!({"state": "recording"}),
        );
        Ok(())
    }

    /// Abandonne la pompe (frames jetées) — la séance continue sans flux.
    fn _spawn_pump(
        &mut self,
        frames_rx: broadcast::Receiver<SampleFrame>,
        pipe_tx: mpsc::Sender<SampleFrame>,
        live_tx: Option<broadcast::Sender<Option<SampleFrame>>>,
    ) {
        let pump_task = tokio::spawn(async move {
            let mut receiver = frames_rx;
            loop {
                match receiver.recv().await {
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
        self.pump_task = Some(pump_task);
    }

    fn _abort_pump(&mut self) {
        if let Some(task) = self.pump_task.take() {
            task.abort();
        }
    }

    /// Met l'acquisition en pause. Les frames suivantes sont jetées, et le
    /// tampon partiel est vidé par le block task (dernier bloc émis avec
    /// l'horodatage de sa première trame) — aucun bloc ne chevauche la
    /// suspension, et aucun échantillon n'est silencieusement perdu.
    ///
    /// Mécanique : le pipe est abandonné (fermeture → le block task flush son
    /// tampon puis se termine) et l'attente est bornée — à l'expiration, le
    /// task est laissé se finir en arrière-plan (comme à l'arrêt).
    pub async fn pause(&mut self) -> Result<(), String> {
        if self.state != AcquisitionState::Recording {
            return Err(format!("acquisition non « recording » (état « {} »)", self.state));
        }
        self._abort_pump();
        // Abandonne le pipe : le block task reçoit la fermeture, flush le
        // tampon partiel et se termine ; les frames en attente sont jetées.
        self.pipe_tx = None;
        if let Some(task) = self.block_task.take() {
            let _ = tokio::time::timeout(std::time::Duration::from_secs(5), task).await;
        }
        self.state = AcquisitionState::Paused;
        self.bus.publish(
            SessionEventKind::StateChanged,
            Some(&self.session_id),
            serde_json::json!({"state": "paused"}),
        );
        Ok(())
    }

    /// Reprend la capture (re-s'abonne au flux du capteur). Un pipe et un
    /// block task frais sont créés : aucun frame de l'avant-pause ne traîne
    /// dans la chaîne, aucun bloc ne chevauche la suspension.
    pub fn resume(
        &mut self,
        frames_rx: broadcast::Receiver<SampleFrame>,
    ) -> Result<(), String> {
        if self.state != AcquisitionState::Paused {
            return Err(format!("acquisition non « paused » (état « {} »)", self.state));
        }
        let Some(pipeline) = self.pipeline.clone() else {
            return Err("pipeline d'acquisition manquant".to_string());
        };
        let Some(sink) = self.sink.clone() else {
            return Err("sink d'acquisition manquant".to_string());
        };
        let (pipe_tx, pipe_rx) = mpsc::channel::<SampleFrame>(128);
        self.pipe_tx = Some(pipe_tx.clone());
        let live_tx = self.live_tx.clone();
        self._spawn_pump(frames_rx, pipe_tx, live_tx);
        let block_task = pipeline.start(pipe_rx, sink);
        self.block_task = Some(block_task);
        self.state = AcquisitionState::Recording;
        self.bus.publish(
            SessionEventKind::StateChanged,
            Some(&self.session_id),
            serde_json::json!({"state": "recording"}),
        );
        Ok(())
    }

    /// Vrai si le block task est terminé — au pause (pipe fermé) ET à l'arrêt.
    /// N'indique donc pas la mort de l'acquisition en soi (état visible via
    /// `state`), seulement la fin du traitement de frames en cours.
    pub fn is_dead(&self) -> bool {
        self.block_task.as_ref().map(|t| t.is_finished()).unwrap_or(true)
    }

    /// Arrêt propre : le pipe se ferme, le pipeline vide son tampon,
    /// l'outbox est drainée. Délai borné.
    pub async fn stop(&mut self) -> StopOutcome {
        if self.state == AcquisitionState::Stopping || self.state == AcquisitionState::Idle {
            return StopOutcome { state: self.state, pending_blocks: 0 };
        }
        self.state = AcquisitionState::Stopping;
        self._abort_pump();
        // Abandonne le clonage du pipe : le block task reçoit la fin.
        self.pipe_tx = None;
        // Abandonne aussi le sender vers l'outbox : le writer reçoit la
        // fermeture du canal et se termine après avoir drainé les blocs
        // restants (au lieu d'attendre tout le délai).
        self.sink = None;
        if let Some(task) = self.block_task.take() {
            let _ = tokio::time::timeout(std::time::Duration::from_secs(30), task).await;
        }
        if let Some(task) = self.writer_task.take() {
            let _ = tokio::time::timeout(std::time::Duration::from_secs(30), task).await;
        }
        if let Some(task) = self.events_task.take() {
            task.abort();
        }
        let pending_blocks = tokio::task::spawn_blocking({
            let outbox = self.outbox.clone();
            let sid = self.session_id.clone();
            move || outbox.pending_stats(Some(&sid)).map(|s| s.pending_blocks + s.inflight_blocks)
        })
        .await
        .ok()
        .and_then(|r| r.ok())
        .unwrap_or(0);

        // Dernier signal « pas de frames live » — les abonnés ferment leur stream.
        if let Some(tx) = self.live_tx.take() {
            let _ = tx.send(None);
        }
        self.pipeline = None;
        self.state = AcquisitionState::Idle;
        self.bus.publish(
            SessionEventKind::StateChanged,
            Some(&self.session_id),
            serde_json::json!({"state": "idle"}),
        );
        StopOutcome { state: AcquisitionState::Idle, pending_blocks }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::collections::HashMap;
    use std::time::Duration;

    fn sensor_info() -> SensorInfo {
        SensorInfo {
            model_code: "test".to_string(),
            serial_number: None,
            firmware: None,
            channels: vec![crate::types::ChannelSpec {
                id: "ch_01".to_string(),
                data_type: crate::types::DataType::EmgRaw,
                units: "uV".to_string(),
                sample_rate: 100.0,
            }],
            battery_percent: None,
        }
    }

    fn frame(n: usize) -> SampleFrame {
        let mut values = HashMap::new();
        values.insert("ch_01".to_string(), vec![0.5; n]);
        SampleFrame { values, host_monotonic_ns: 0, device_counter: None }
    }

    fn temp_outbox(tag: &str) -> (ShareOutbox, std::path::PathBuf) {
        let dir = std::env::temp_dir().join(format!(
            "sensor-relay-acq-test-{}-{}-{}",
            std::process::id(),
            tag,
            chrono::Utc::now().timestamp_nanos_opt().unwrap_or(0)
        ));
        let _ = std::fs::remove_dir_all(&dir);
        let store = Arc::new(OutboxStore::new(dir.join("outbox.sqlite"), 64));
        (store, dir)
    }

    type ShareOutbox = Arc<OutboxStore>;

    #[tokio::test]
    async fn start_pause_resume_stop_lifecycle() {
        let (outbox, dir) = temp_outbox("lifecycle");
        let bus = Arc::new(EventBus::new(16));
        let (tx, rx) = broadcast::channel::<SampleFrame>(32);
        let mut acq = Acquisition::new(
            "sess-lifecycle".to_string(),
            "dev-lifecycle".to_string(),
            "id-lifecycle".to_string(),
            bus,
            outbox.clone(),
            100,
        );

        acq.start(rx, None, sensor_info(), None, None).await.unwrap();
        for _ in 0..7 {
            let _ = tx.send(frame(2));
        }
        tokio::time::sleep(Duration::from_millis(300)).await;
        assert_eq!(acq.state, AcquisitionState::Recording);

        // Pause : le block task flush le tampon partiel et se termine.
        acq.pause().await.unwrap();
        assert_eq!(acq.state, AcquisitionState::Paused);
        assert!(acq.is_dead(), "le block task doit être terminé à la pause");

        // Reprise : pipe et block task frais (le pipeline partagé persiste).
        let (_tx2, rx2) = broadcast::channel::<SampleFrame>(4);
        acq.resume(rx2).unwrap();
        assert_eq!(acq.state, AcquisitionState::Recording);
        assert!(!acq.is_dead(), "le block task doit être vivant à la reprise");

        // Arrêt : tampon drainé, outbox drainée.
        let outcome = acq.stop().await;
        assert_eq!(acq.state, AcquisitionState::Idle);
        assert!(outcome.pending_blocks >= 1, "au moins un bloc doit rester en outbox");

        let _ = std::fs::remove_dir_all(&dir);
    }
}
