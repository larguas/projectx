//! Pipeline d'enregistrement (P04) : collecte → blocage → formatage.
//!
//! Simplification honnête : les validations fines par échantillon sont remplacées
//! par des compteurs de qualité en direct. La logique de blocage/formatage est
//! fidèle au contrat v1.0 (un bloc = une durée, tous les canaux à même nombre
//! d'échantillons).
use std::collections::HashMap;
use std::sync::{Arc, Mutex};
use tokio::sync::mpsc;

use crate::types::{SampleFrame, SensorInfo, TransportType};

/// Rapport de qualité consultable en direct.
#[derive(Debug, Clone, Default)]
pub struct QualityReport {
    pub frames_received: u64,
    pub blocks_produced: u64,
    pub samples_received: u64,
    pub samples_emitted: u64,
    pub dropped_samples_by_cause: HashMap<String, u64>,
    pub measured_frequency_hz: Option<f64>,
    pub declared_frequency_hz: Option<f64>,
}

impl QualityReport {
    pub fn dropped_total(&self) -> u64 {
        self.dropped_samples_by_cause.values().sum()
    }
}

/// Bloc sérialisé pour le fil (v1.0).
#[derive(Debug, Clone, serde::Serialize)]
pub struct BlockWire {
    pub protocol_version: String,
    pub session_id: String,
    pub device_id: String,
    pub sequence_number: i64,
    pub acquisition_timestamp: String,
    pub client_sent_at: String,
    pub sample_rate: f64,
    pub data_type: String,
    pub channels: Vec<BlockChannel>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub metadata: Option<BlockMetadata>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub dropped_samples: Option<i64>,
}

#[derive(Debug, Clone, serde::Serialize)]
pub struct BlockChannel {
    pub channel_id: String,
    pub units: String,
    pub samples: Vec<f64>,
}

#[derive(Debug, Clone, serde::Serialize)]
pub struct BlockMetadata {
    pub source: String,
    pub connection_type: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub device_model: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub client_version: Option<String>,
}

/// Configuration du pipeline.
#[derive(Debug, Clone)]
pub struct PipelineConfig {
    pub session_id: String,
    pub device_id: String,
    pub sensor_info: SensorInfo,
    pub connection_type: Option<TransportType>,
    pub block_duration_ms: u64,
}

/// Horloge d'acquisition (pour les marqueurs).
#[derive(Debug, Clone)]
pub struct PrimaryClock {
    start: std::time::Instant,
}

impl PrimaryClock {
    pub fn new() -> Self {
        Self { start: std::time::Instant::now() }
    }
    pub fn elapsed_seconds(&self) -> f64 {
        self.start.elapsed().as_secs_f64()
    }
}

/// Sink async pour les blocs (l'outbox Writer).
#[derive(Clone)]
pub struct SinkHandle {
    pub send: mpsc::Sender<BlockWire>,
}

impl SinkHandle {
    pub async fn write(&self, block: BlockWire) {
        let _ = self.send.send(block).await;
    }
}

/// Pipeline d'enregistrement : consomme les trames et écrit les blocs.
pub struct RecordingPipeline {
    pub config: PipelineConfig,
    pub quality: Arc<Mutex<QualityReport>>,
    sequence: Arc<Mutex<i64>>,
    /// Tampon par canal : échantillons horodatés (valeur, instant de prise)
    /// en attente de bloc. L'horodatage permet d'écrire `acquisition_timestamp`
    /// sur l'instant de la PREMIÈRE trame incluse dans le bloc — jamais sur
    /// l'instant de construction du bloc (qui peut être bien après la pause).
    buffer: Arc<Mutex<HashMap<String, Vec<(f64, chrono::DateTime<chrono::Utc>)>>>>,
    primary_clock: PrimaryClock,
    target_samples: usize,
}

impl RecordingPipeline {
    pub fn new(config: PipelineConfig, sequence: Arc<Mutex<i64>>) -> Self {
        let sample_rate = config.sensor_info.channels.first().map(|c| c.sample_rate).unwrap_or(100.0);
        let target = (sample_rate * config.block_duration_ms as f64 / 1000.0).round().max(1.0) as usize;
        let mut q = QualityReport::default();
        q.declared_frequency_hz = Some(sample_rate);
        Self {
            target_samples: target,
            quality: Arc::new(Mutex::new(q)),
            sequence,
            buffer: Arc::new(Mutex::new(HashMap::new())),
            primary_clock: PrimaryClock::new(),
            config,
        }
    }

    pub fn primary_clock(&self) -> PrimaryClock {
        self.primary_clock.clone()
    }

    pub fn sequence(&self) -> &Arc<Mutex<i64>> {
        &self.sequence
    }

    /// Crée le canal vers le consommateur (l'outbox Writer).
    pub fn sink(&self) -> (SinkHandle, mpsc::Receiver<BlockWire>) {
        let (tx, rx) = mpsc::channel(32);
        (SinkHandle { send: tx }, rx)
    }

    /// Lance la tâche de production de blocs.
    pub fn start(self: Arc<Self>, frames: mpsc::Receiver<SampleFrame>, sink: SinkHandle) -> tokio::task::JoinHandle<()> {
        let this = self.clone();
        tokio::spawn(async move {
            this.run(frames, sink).await;
        })
    }

    async fn run(self: std::sync::Arc<Self>, mut frames: mpsc::Receiver<SampleFrame>, sink: SinkHandle) {
        loop {
            let frame = match frames.recv().await {
                Some(f) => f,
                None => break,
            };
            {
                let mut q = self.quality.lock().unwrap();
                q.frames_received += 1;
                q.samples_received += frame.values.values().map(|v| v.len() as u64).sum::<u64>();
            }
            {
                let now = chrono::Utc::now();
                let mut buf = self.buffer.lock().unwrap();
                for (ch_id, values) in frame.values.iter() {
                    buf.entry(ch_id.clone()).or_default().extend(values.iter().map(|v| (*v, now)));
                }
            }
            self.maybe_flush(&sink).await;
        }
        self.flush_remaining(&sink).await;
    }

    async fn maybe_flush(self: &std::sync::Arc<Self>, sink: &SinkHandle) {
        let min_len = {
            let buf = self.buffer.lock().unwrap();
            buf.values().map(|v| v.len()).min().unwrap_or(0)
        };
        if min_len >= self.target_samples {
            self.flush(sink, false).await;
        }
    }

    /// Émet un bloc (toujours complet) à partir du tampon.
    async fn flush(self: &std::sync::Arc<Self>, sink: &SinkHandle, final_: bool) {
        let block = {
            let mut buf = self.buffer.lock().unwrap();
            if buf.is_empty() {
                return;
            }
            // Longueur du bloc = min des buffers présents, borné par la cible.
            let min_len = buf.values().map(|v| v.len()).min().unwrap_or(0);
            let target = min_len.min(self.target_samples);
            if target == 0 {
                return;
            }
            if !final_ && min_len < self.target_samples {
                return; // pas assez d'échantillons pour un bloc complet
            }
            // Horodatage du premier échantillon du bloc (instant de prise),
            // jamais celui de la construction du bloc.
            let first_sample_at = buf.values().find_map(|v| v.first().map(|(_, ts)| *ts));
            let mut out_channels: Vec<BlockChannel> = Vec::new();
            for (ch_id, values) in buf.iter() {
                let spec = self.config.sensor_info.channels.iter().find(|c| &c.id == ch_id);
                let Some(spec) = spec else { continue };
                out_channels.push(BlockChannel {
                    channel_id: ch_id.clone(),
                    units: spec.units.clone(),
                    samples: values[..target].iter().map(|(v, _)| *v).collect(),
                });
            }
            if out_channels.is_empty() {
                buf.clear();
                return;
            }
            let n = target as u64;
            let total = n * out_channels.len() as u64;
            {
                let mut q = self.quality.lock().unwrap();
                q.blocks_produced += 1;
                q.samples_emitted += total;
            }
            let seq = {
                let mut s = self.sequence.lock().unwrap();
                let v = *s;
                *s += 1;
                v
            };
            // Consommer les échantillons émis.
            for (_ch_id, values) in buf.iter_mut() {
                let remove = target.min(values.len());
                values.drain(..remove);
            }
            buf.retain(|_k, v| !v.is_empty());

            let sample_rate = self.config.sensor_info.channels.first().map(|c| c.sample_rate).unwrap_or(100.0);
            let data_type = self.config.sensor_info.channels.first().map(|c| c.data_type.to_string()).unwrap_or_else(|| "emg_raw".to_string());
            let now = chrono::Utc::now();
            let acquisition_at = first_sample_at.unwrap_or(now);
            BlockWire {
                protocol_version: "1.0".to_string(),
                session_id: self.config.session_id.clone(),
                device_id: self.config.device_id.clone(),
                sequence_number: seq,
                acquisition_timestamp: acquisition_at.to_rfc3339_opts(chrono::SecondsFormat::Millis, true),
                client_sent_at: now.to_rfc3339_opts(chrono::SecondsFormat::Millis, true),
                sample_rate,
                data_type,
                channels: out_channels,
                metadata: Some(BlockMetadata {
                    source: "pc_agent".to_string(),
                    connection_type: self.config.connection_type.unwrap_or(TransportType::Other).to_string(),
                    device_model: None,
                    client_version: Some(env!("CARGO_PKG_VERSION").to_string()),
                }),
                dropped_samples: None,
            }
        }; // tampon libéré ici
        sink.write(block).await;
    }

    async fn flush_remaining(self: &std::sync::Arc<Self>, sink: &SinkHandle) {
        self.flush(sink, true).await;
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::types::{ChannelSpec, DataType, SensorInfo};
    use std::collections::HashMap;
    use std::time::Duration;

    fn config() -> PipelineConfig {
        PipelineConfig {
            session_id: "sess-test".to_string(),
            device_id: "dev-test".to_string(),
            sensor_info: SensorInfo {
                model_code: "test".to_string(),
                serial_number: None,
                firmware: None,
                channels: vec![ChannelSpec {
                    id: "ch_01".to_string(),
                    data_type: DataType::EmgRaw,
                    units: "uV".to_string(),
                    sample_rate: 100.0,
                }],
            },
            connection_type: None,
            block_duration_ms: 100,
        }
    }

    fn frame(samples: usize) -> SampleFrame {
        let mut values = HashMap::new();
        values.insert("ch_01".to_string(), vec![0.5; samples]);
        SampleFrame { values, host_monotonic_ns: 0, device_counter: None }
    }

    #[tokio::test]
    async fn acquisition_timestamp_is_first_sample_time_not_build_time() {
        let pipeline = std::sync::Arc::new(RecordingPipeline::new(
            config(),
            std::sync::Arc::new(std::sync::Mutex::new(0i64)),
        ));
        let (sink, mut rx) = pipeline.sink();
        let (tx, rx_frames) = tokio::sync::mpsc::channel::<SampleFrame>(16);
        let _task = pipeline.clone().start(rx_frames, sink.clone());

        // Frame A (6 échantillons), pause artificielle, frame B (6).
        // Le bloc se construit à la réception de B (12 échantillons ≥ cible 10).
        // Le ts HONNÊTE (première trame = frame A) est nettement plus ancien
        // que l'instant de construction.
        let before_a = chrono::Utc::now();
        tx.send(frame(6)).await.unwrap();
        tokio::time::sleep(Duration::from_millis(400)).await;
        let before_b = chrono::Utc::now();
        tx.send(frame(6)).await.unwrap();

        let block = tokio::time::timeout(Duration::from_secs(2), rx.recv())
            .await
            .expect("bloc attendu")
            .expect("bloc présent");

        let ts = chrono::DateTime::parse_from_rfc3339(&block.acquisition_timestamp)
            .expect("timestamp ISO-8601")
            .with_timezone(&chrono::Utc);
        assert!(
            ts <= before_b - chrono::Duration::milliseconds(100),
            "acquisition_timestamp ({ts}) devrait être celui de la première trame (frame A), pas celui de la construction du bloc ({before_b})"
        );
        assert!(
            ts >= before_a - chrono::Duration::milliseconds(5),
            "acquisition_timestamp ({ts}) devrait être proche de l'émission de la frame A ({before_a})"
        );
        assert_eq!(block.sequence_number, 0);
        assert_eq!(block.channels[0].samples.len(), 10);
        drop(tx);
    }

    #[tokio::test]
    async fn partial_buffer_flushed_on_channel_close() {
        let pipeline = std::sync::Arc::new(RecordingPipeline::new(
            config(),
            std::sync::Arc::new(std::sync::Mutex::new(0i64)),
        ));
        let (sink, mut rx) = pipeline.sink();
        let (tx, rx_frames) = tokio::sync::mpsc::channel::<SampleFrame>(16);
        let task = pipeline.clone().start(rx_frames, sink.clone());

        // Moins d'échantillons qu'un bloc complet — flush à la fermeture.
        tx.send(frame(4)).await.unwrap();
        tokio::time::sleep(Duration::from_millis(100)).await;
        drop(tx);

        let block = tokio::time::timeout(Duration::from_secs(2), rx.recv())
            .await
            .expect("bloc attendu")
            .expect("bloc présent");
        assert_eq!(block.channels[0].samples.len(), 4);
        task.await.unwrap();
    }
}
