//! Pipeline d'enregistrement (P04) : collecte → blocage → formatage.
//!
//! Simplification honnête : les validations fines par échantillon sont remplacées
//! par des compteurs de qualité en direct. La logique de blocage/formatage est
//! fidèle au contrat v1.0 (un bloc = une durée, tous les canaux à même nombre
//! d'échantillons).
use std::collections::HashMap;
use std::sync::{Arc, Mutex};
use tokio::sync::mpsc;

use crate::types::{ChannelSpec, SampleFrame, SensorInfo, TransportType};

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

/// Groupe de flux : canaux partageant un même `data_type`.
///
/// PROTOCOL.md §2 : un seul `data_type` par bloc ; §7 : `sequence_number` par
/// `(device, data_type)`. MyoX (EMG 2000 Hz + IMU 500 Hz) produit trois flux
/// indépendants ; MyoWare n'en produit qu'un — comportement identique à avant.
#[derive(Debug, Clone)]
struct StreamGroup {
    data_type: String,
    sample_rate: f64,
    channel_ids: Vec<String>,
    /// Nombre d'échantillons par canal pour un bloc complet à ce débit.
    target: usize,
}

fn build_stream_groups(channels: &[ChannelSpec], block_duration_ms: u64) -> Vec<StreamGroup> {
    let mut groups: Vec<StreamGroup> = Vec::new();
    for channel in channels {
        let data_type = channel.data_type.to_string();
        match groups.iter_mut().find(|g| g.data_type == data_type) {
            Some(group) => {
                if !group.channel_ids.contains(&channel.id) {
                    group.channel_ids.push(channel.id.clone());
                }
            }
            None => groups.push(StreamGroup {
                data_type,
                sample_rate: channel.sample_rate,
                channel_ids: vec![channel.id.clone()],
                target: (channel.sample_rate * block_duration_ms as f64 / 1000.0)
                    .round()
                    .max(1.0) as usize,
            }),
        }
    }
    groups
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
///
/// Un bloc par groupe de flux (`data_type`) et par fenêtre d'échantillons —
/// PROTOCOL.md §2 (un seul `data_type` par bloc) et §7 (séquence par
/// `(device, data_type)`). MyoX produit trois flux indépendants (EMG 2000 Hz,
/// accéléro 500 Hz, gyro 500 Hz) ; MyoWare n'en produit qu'un — comportement
/// alors identique à avant.
pub struct RecordingPipeline {
    pub config: PipelineConfig,
    pub quality: Arc<Mutex<QualityReport>>,
    /// Compteur de séquence par `data_type` (initialisé depuis l'outbox — §7).
    sequence: Arc<Mutex<HashMap<String, i64>>>,
    /// Tampon par canal : échantillons horodatés (valeur, instant de prise)
    /// en attente de bloc. L'horodatage permet d'écrire `acquisition_timestamp`
    /// sur l'instant de la PREMIÈRE trame incluse dans le bloc — jamais sur
    /// l'instant de construction du bloc (qui peut être bien après la pause).
    buffer: Arc<Mutex<HashMap<String, Vec<(f64, chrono::DateTime<chrono::Utc>)>>>>,
    primary_clock: PrimaryClock,
    /// Groupes de flux (canaux par `data_type`), dans l'ordre d'apparition.
    groups: Vec<StreamGroup>,
}

impl RecordingPipeline {
    pub fn new(config: PipelineConfig) -> Self {
        let declared = config.sensor_info.channels.first().map(|c| c.sample_rate).unwrap_or(100.0);
        let groups = build_stream_groups(&config.sensor_info.channels, config.block_duration_ms);
        let q = QualityReport {
            declared_frequency_hz: Some(declared),
            ..Default::default()
        };
        Self {
            groups,
            quality: Arc::new(Mutex::new(q)),
            sequence: Arc::new(Mutex::new(HashMap::new())),
            buffer: Arc::new(Mutex::new(HashMap::new())),
            primary_clock: PrimaryClock::new(),
            config,
        }
    }

    pub fn primary_clock(&self) -> PrimaryClock {
        self.primary_clock.clone()
    }

    /// Compteur de séquence par `data_type` — initialisé par l'acquisition
    /// depuis l'outbox (reprise de séance — PROTOCOL.md §7).
    pub fn sequence(&self) -> &Arc<Mutex<HashMap<String, i64>>> {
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
        for group in &self.groups {
            let min_len = {
                let buf = self.buffer.lock().unwrap();
                group.channel_ids.iter().filter_map(|id| buf.get(id)).map(|v| v.len()).min().unwrap_or(0)
            };
            if min_len >= group.target {
                self.flush_group(sink, group, false).await;
            }
        }
    }

    /// Émet un bloc (toujours complet) pour un groupe de flux depuis le tampon.
    async fn flush_group(self: &std::sync::Arc<Self>, sink: &SinkHandle, group: &StreamGroup, final_: bool) {
        let block = {
            let mut buf = self.buffer.lock().unwrap();
            // Longueur du bloc = min des buffers du groupe, bornée par la cible
            // du débit de ce groupe.
            let min_len = group
                .channel_ids
                .iter()
                .filter_map(|id| buf.get(id))
                .map(|v| v.len())
                .min()
                .unwrap_or(0);
            let target = min_len.min(group.target);
            if target == 0 {
                return;
            }
            if !final_ && min_len < group.target {
                return; // pas assez d'échantillons pour un bloc complet
            }
            // Horodatage du premier échantillon du bloc (instant de prise),
            // jamais celui de la construction du bloc.
            let first_sample_at = group
                .channel_ids
                .iter()
                .filter_map(|id| buf.get(id))
                .find_map(|v| v.first().map(|(_, ts)| *ts));
            let mut out_channels: Vec<BlockChannel> = Vec::new();
            for ch_id in &group.channel_ids {
                let Some(values) = buf.get(ch_id) else { continue };
                let Some(spec) = self.config.sensor_info.channels.iter().find(|c| &c.id == ch_id) else { continue };
                out_channels.push(BlockChannel {
                    channel_id: ch_id.clone(),
                    units: spec.units.clone(),
                    samples: values[..target].iter().map(|(v, _)| *v).collect(),
                });
            }
            if out_channels.is_empty() {
                for ch_id in &group.channel_ids {
                    buf.remove(ch_id);
                }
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
                let mut seqs = self.sequence.lock().unwrap();
                let entry = seqs.entry(group.data_type.clone()).or_insert(0);
                let v = *entry;
                *entry += 1;
                v
            };
            // Consommer les échantillons émis (canaux du groupe uniquement).
            for ch_id in &group.channel_ids {
                if let Some(values) = buf.get_mut(ch_id) {
                    let remove = target.min(values.len());
                    values.drain(..remove);
                    if values.is_empty() {
                        buf.remove(ch_id);
                    }
                }
            }

            let now = chrono::Utc::now();
            let acquisition_at = first_sample_at.unwrap_or(now);
            BlockWire {
                protocol_version: "1.0".to_string(),
                session_id: self.config.session_id.clone(),
                device_id: self.config.device_id.clone(),
                sequence_number: seq,
                acquisition_timestamp: acquisition_at.to_rfc3339_opts(chrono::SecondsFormat::Millis, true),
                client_sent_at: now.to_rfc3339_opts(chrono::SecondsFormat::Millis, true),
                sample_rate: group.sample_rate,
                data_type: group.data_type.clone(),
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
        for group in self.groups.iter() {
            self.flush_group(sink, group, true).await;
        }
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
                battery_percent: None,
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
        let pipeline = std::sync::Arc::new(RecordingPipeline::new(config()));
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
        let pipeline = std::sync::Arc::new(RecordingPipeline::new(config()));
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

    /// Configuration MyoX-like : EMG 2 canaux @ 2000 Hz + IMU par axe @ 500 Hz.
    fn multi_config() -> PipelineConfig {
        let mut channels = vec![
            ChannelSpec { id: "ch_01".to_string(), data_type: DataType::EmgRaw, units: "uV".to_string(), sample_rate: 2000.0 },
            ChannelSpec { id: "ch_02".to_string(), data_type: DataType::EmgRaw, units: "uV".to_string(), sample_rate: 2000.0 },
        ];
        for axis in ["x", "y", "z"] {
            channels.push(ChannelSpec {
                id: format!("imu_acc_{axis}"),
                data_type: DataType::ImuAccel,
                units: "g".to_string(),
                sample_rate: 500.0,
            });
        }
        PipelineConfig {
            session_id: "sess-multi".to_string(),
            device_id: "dev-multi".to_string(),
            sensor_info: SensorInfo {
                model_code: "myox".to_string(),
                serial_number: None,
                firmware: None,
                channels,
                battery_percent: None,
            },
            connection_type: None,
            block_duration_ms: 100,
        }
    }

    fn mixed_frame(channel_ids: &[&str], samples: usize) -> SampleFrame {
        let mut values = HashMap::new();
        for id in channel_ids {
            values.insert(id.to_string(), vec![1.0; samples]);
        }
        SampleFrame { values, host_monotonic_ns: 0, device_counter: None }
    }

    #[tokio::test]
    async fn per_data_type_blocks_and_sequences() {
        let pipeline = std::sync::Arc::new(RecordingPipeline::new(multi_config()));
        let (sink, mut rx) = pipeline.sink();
        let (tx, rx_frames) = tokio::sync::mpsc::channel::<SampleFrame>(64);
        let task = pipeline.clone().start(rx_frames, sink.clone());

        // EMG : 10 frames × 20 = 200 échantillons/canal = 1 bloc complet (cible 200).
        for _ in 0..10 {
            tx.send(mixed_frame(&["ch_01", "ch_02"], 20)).await.unwrap();
        }
        // IMU acc : 5 frames × 10 = 50 échantillons/axe = 1 bloc complet (cible 50).
        for _ in 0..5 {
            tx.send(mixed_frame(&["imu_acc_x", "imu_acc_y", "imu_acc_z"], 10))
                .await.unwrap();
        }

        let mut blocks = Vec::new();
        for _ in 0..2 {
            let block = tokio::time::timeout(Duration::from_secs(2), rx.recv())
                .await
                .expect("blocs attendus")
                .expect("bloc présent");
            blocks.push(block);
        }
        drop(tx);
        task.await.unwrap();

        // Un bloc par data_type, avec le débit et les canaux de SON groupe.
        let emg = blocks.iter().find(|b| b.data_type == "emg_raw").expect("bloc emg_raw");
        assert_eq!(emg.sample_rate, 2000.0);
        assert_eq!(emg.sequence_number, 0);
        assert_eq!(emg.channels.len(), 2);
        assert!(emg.channels.iter().all(|c| c.samples.len() == 200));

        let acc = blocks.iter().find(|b| b.data_type == "imu_accel").expect("bloc imu_accel");
        assert_eq!(acc.sample_rate, 500.0);
        assert_eq!(acc.sequence_number, 0); // séquence indépendante par data_type (§7)
        assert_eq!(acc.channels.len(), 3);
        assert!(acc.channels.iter().all(|c| c.samples.len() == 50));

        // Pas de bloc gyro (aucune frame gyro envoyée).
        assert!(blocks.iter().all(|b| b.data_type != "imu_gyro"));
    }
}
