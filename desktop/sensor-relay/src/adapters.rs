//! Adaptateurs capteurs : synthétique (synthèse déterministe).
//!
//! Modèle : `connect()` démarre une tâche de production alimentant un canal
//! de diffusion (broadcast). Chaque séance s'abonne à un récepteur frais —
//! la même connexion peut alimenter plusieurs séances successives.
use std::collections::HashMap;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};

use tokio::sync::broadcast;

use crate::types::{
    AdapterEvent, AdapterEventKind, ChannelSpec, DataType, SensorDescriptor, SensorInfo,
    SampleFrame, TransportType,
};

/// Erreur d'adaptateur.
#[derive(Debug, thiserror::Error)]
pub enum AdapterError {
    #[error("Capteur inconnu : {0}")]
    Unknown(String),
    #[error("Connexion refusée : {0}")]
    Refused(String),
}

fn rng_f64(seed: u64) -> f64 {
    // PRNG simple déterministe (xorshift64*).
    let mut s = seed.wrapping_add(0x9E3779B97F4A7C15);
    s ^= s >> 12;
    s ^= s << 25;
    s ^= s >> 27;
    ((s.wrapping_mul(0x2545F4914F6CDD1D)) >> 11) as f64 / (1u64 << 53) as f64
}

fn pseudo_emg(i: usize, sample_rate: f64) -> f64 {
    let t = i as f64 / sample_rate;
    let envelope = (t * 2.5).sin().abs();
    let noise = rng_f64(i as u64) * 0.6 + 0.2;
    (envelope * 100.0 + noise * 20.0).max(0.0)
}

/// Identité + paramètres de l'adaptateur synthétique.
pub struct SyntheticAdapter {
    pub descriptor: SensorDescriptor,
    pub emg_channels: usize,
    pub sample_rate: f64,
    pub frame_size: usize,
    pub realtime: bool,
    pub seed: u64,
    pub model_code: String,
    pub serial_number: Option<String>,
    pub firmware: String,
    pub disconnect_after_frames: Option<usize>,
}

impl Default for SyntheticAdapter {
    fn default() -> Self {
        Self::new()
    }
}

impl SyntheticAdapter {
    pub fn new() -> Self {
        Self {
            descriptor: SensorDescriptor {
                identifier: "synthetic-001".to_string(),
                name: "Capteur synthétique".to_string(),
                transport: TransportType::Other,
            },
            emg_channels: 2,
            sample_rate: 500.0,
            frame_size: 50,
            realtime: false,
            seed: 0,
            model_code: "synthetic".to_string(),
            serial_number: Some("SYN-0001".to_string()),
            firmware: "0.0.0".to_string(),
            disconnect_after_frames: None,
        }
    }

    pub fn with_emg_channels(mut self, n: usize) -> Self {
        self.emg_channels = n;
        self
    }

    pub fn with_sample_rate(mut self, rate: f64) -> Self {
        self.sample_rate = rate;
        self
    }

    pub fn with_serial_number(mut self, serial: Option<String>) -> Self {
        self.serial_number = serial;
        self
    }

    pub fn with_model_code(mut self, code: String) -> Self {
        self.model_code = code;
        self
    }

    pub fn with_disconnect_after_frames(mut self, n: usize) -> Self {
        self.disconnect_after_frames = Some(n);
        self
    }

    pub async fn discover(&self) -> Vec<SensorDescriptor> {
        vec![self.descriptor.clone()]
    }

    pub fn build_info(&self) -> SensorInfo {
        SensorInfo {
            model_code: self.model_code.clone(),
            serial_number: self.serial_number.clone(),
            firmware: Some(self.firmware.clone()),
            channels: (0..self.emg_channels)
                .map(|i| ChannelSpec {
                    id: format!("emg_{i}"),
                    data_type: DataType::EmgRaw,
                    units: "uV".to_string(),
                    sample_rate: self.sample_rate,
                })
                .collect(),
        }
    }

    /// Lance la production de trames ; retourne le handle de connexion.
    pub fn connect(&self) -> ConnectionHandle {
        let info = self.build_info();
        // Buffer de diffusion : toutes les séances abonnées reçoivent chaque trame.
        let (frames_tx, _) = broadcast::channel::<SampleFrame>(256);
        let (events_tx, _) = broadcast::channel::<AdapterEvent>(64);
        let stop = Arc::new(AtomicBool::new(false));
        let stop_clone = stop.clone();
        let frames_tx_clone = frames_tx.clone();
        let events_tx_clone = events_tx.clone();
        let emg_channels = self.emg_channels;
        let sample_rate = self.sample_rate;
        let frame_size = self.frame_size;
        let disconnect_after = self.disconnect_after_frames;
        let realtime = self.realtime;

        tokio::spawn(async move {
            let mut counter = 0usize;
            let mut emitted = 0usize;
            let _ = events_tx_clone.send(AdapterEvent { kind: AdapterEventKind::Connected, error: None });
            while !stop_clone.load(Ordering::SeqCst) {
                let mut values: HashMap<String, Vec<f64>> = HashMap::new();
                for i in 0..emg_channels {
                    let ch_id = format!("emg_{i}");
                    let frame: Vec<f64> = (0..frame_size)
                        .map(|j| {
                            let idx = counter * frame_size + j + i;
                            pseudo_emg(idx, sample_rate)
                        })
                        .collect();
                    values.insert(ch_id, frame);
                }
                let frame = SampleFrame {
                    values,
                    host_monotonic_ns: 0,
                    device_counter: Some(counter as i64),
                };
                // Envoi persistant : les récepteurs lents rattrapent via Lagged.
                let _ = frames_tx_clone.send(frame);
                emitted += 1;
                counter += 1;
                if let Some(limit) = disconnect_after {
                    if emitted >= limit {
                        let _ = events_tx_clone.send(AdapterEvent { kind: AdapterEventKind::Disconnected, error: None });
                        break;
                    }
                }
                if realtime {
                    let interval_ms = (frame_size as f64 / sample_rate * 1000.0).max(1.0);
                    tokio::time::sleep(std::time::Duration::from_millis(interval_ms as u64)).await;
                } else {
                    tokio::task::yield_now().await;
                }
            }
        });

        ConnectionHandle {
            descriptor: self.descriptor.clone(),
            info: Some(info),
            frames_tx,
            events_tx,
            stop,
        }
    }
}

/// Connexion gérée — possède le flux de frames (broadcast) et les événements.
pub struct ConnectionHandle {
    pub descriptor: SensorDescriptor,
    pub info: Option<SensorInfo>,
    frames_tx: broadcast::Sender<SampleFrame>,
    events_tx: broadcast::Sender<AdapterEvent>,
    pub stop: Arc<AtomicBool>,
}

impl ConnectionHandle {
    /// Nouveau récepteur de frames pour une séance (multiple abonnements).
    pub fn take_frames(&self) -> broadcast::Receiver<SampleFrame> {
        self.frames_tx.subscribe()
    }

    /// Nouveau récepteur d'événements pour une séance.
    pub fn take_events(&self) -> broadcast::Receiver<AdapterEvent> {
        self.events_tx.subscribe()
    }

    pub fn connected(&self) -> bool {
        !self.stop.load(Ordering::SeqCst)
    }
}

/// État d'une connexion active (métadonnées persistantes).
pub struct ManagedConnectionState {
    pub descriptor: SensorDescriptor,
    pub info: Option<SensorInfo>,
    pub stop: Arc<AtomicBool>,
    handle: std::sync::Mutex<ConnectionHandle>,
}

/// Ensemble de capteurs gérés (scan/connect/disconnect).
pub struct DeviceManager {
    adapters: Vec<Arc<SyntheticAdapter>>,
    connections: Arc<Mutex<HashMap<String, Arc<ManagedConnectionState>>>>,
}

impl Clone for DeviceManager {
    fn clone(&self) -> Self {
        Self {
            adapters: self.adapters.clone(),
            connections: self.connections.clone(),
        }
    }
}

impl DeviceManager {
    pub fn new(adapters: Vec<Arc<SyntheticAdapter>>) -> Self {
        Self {
            adapters,
            connections: Arc::new(Mutex::new(HashMap::new())),
        }
    }

    /// Identifie l'adaptateur propriétaire d'un identifiant.
    fn find_adapter(&self, identifier: &str) -> Option<Arc<SyntheticAdapter>> {
        // L'adaptateur synthétique n'expose qu'un seul descripteur ;
        // on matche la description brute.
        self.adapters
            .iter()
            .find(|a| a.descriptor.identifier == identifier)
            .cloned()
    }

    pub async fn scan(&self) -> Vec<SensorDescriptor> {
        let mut out: Vec<SensorDescriptor> = Vec::new();
        for adapter in &self.adapters {
            for d in adapter.discover().await {
                if !out.iter().any(|e| e.identifier == d.identifier) {
                    out.push(d);
                }
            }
        }
        out
    }

    pub async fn connect(&self, identifier: &str) -> Result<Arc<ManagedConnectionState>, AdapterError> {
        {
            let conns = self.connections.lock().unwrap();
            if let Some(existing) = conns.get(identifier) {
                return Ok(existing.clone());
            }
        }
        let adapter = self
            .find_adapter(identifier)
            .ok_or_else(|| AdapterError::Unknown(identifier.to_string()))?;
        let handle = adapter.connect();
        let state = Arc::new(ManagedConnectionState {
            descriptor: adapter.descriptor.clone(),
            info: handle.info.clone(),
            stop: handle.stop.clone(),
            handle: std::sync::Mutex::new(handle),
        });
        self.connections.lock().unwrap().insert(identifier.to_string(), state.clone());
        Ok(state)
    }

    /// Nouveau récepteur de frames pour une séance (re-entrant).
    pub fn take_frames(&self, identifier: &str) -> Option<broadcast::Receiver<SampleFrame>> {
        let conns = self.connections.lock().unwrap();
        let state = conns.get(identifier)?;
        let handle = state.handle.lock().unwrap();
        Some(handle.take_frames())
    }

    /// Nouveau récepteur d'événements pour une séance.
    pub fn take_events(&self, identifier: &str) -> Option<broadcast::Receiver<AdapterEvent>> {
        let conns = self.connections.lock().unwrap();
        let state = conns.get(identifier)?;
        let handle = state.handle.lock().unwrap();
        Some(handle.take_events())
    }

    pub async fn disconnect(&self, identifier: &str) -> Result<(), AdapterError> {
        let mut conns = self.connections.lock().unwrap();
        if let Some(state) = conns.remove(identifier) {
            state.stop.store(true, Ordering::SeqCst);
            Ok(())
        } else {
            Err(AdapterError::Unknown(identifier.to_string()))
        }
    }

    /// Métadonnées des connexions actives.
    pub fn list_connections(&self) -> Vec<crate::types::ConnectionInfo> {
        let conns = self.connections.lock().unwrap();
        conns
            .values()
            .filter(|s| !s.stop.load(Ordering::SeqCst))
            .map(|s| crate::types::ConnectionInfo {
                identifier: s.descriptor.identifier.clone(),
                name: s.descriptor.name.clone(),
                transport: s.descriptor.transport,
                connected: !s.stop.load(Ordering::SeqCst),
                info: s.info.clone(),
            })
            .collect()
    }

    pub async fn close_all(&self) {
        let conns: Vec<Arc<ManagedConnectionState>> = self.connections.lock().unwrap().drain().map(|(_, v)| v).collect();
        for state in conns {
            state.stop.store(true, Ordering::SeqCst);
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[tokio::test]
    async fn synthetic_connect_produces_frames() {
        let manager = DeviceManager::new(vec![Arc::new(SyntheticAdapter::new())]);
        let _state = manager.connect("synthetic-001").await.unwrap();
        let mut frames = manager.take_frames("synthetic-001").unwrap();
        let frame = tokio::time::timeout(std::time::Duration::from_secs(2), frames.recv())
            .await
            .unwrap();
        // recv() -> Result<SampleFrame, RecvError>
        assert!(matches!(frame, Ok(_)));
        manager.close_all().await;
    }
}
