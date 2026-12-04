//! Adaptateurs capteurs (P10/P16).
//!
//! `DeviceManager` est le registre central : il découvre les capteurs
//! (scan), les connecte (connect) et les ferme (disconnect). Le seul
//! adaptateur de production est [`MyowareBleAdapter`] (BLE / CoreBluetooth).
//! L'adaptateur synthétique n'est disponible qu'en test et n'est jamais
//! utilisé au runtime — le daemon ne retombe jamais dessus.
use std::collections::HashMap;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};

use tokio::sync::broadcast;

use btleplug::api::Peripheral as _;

use crate::types::{
    AdapterEvent, AdapterEventKind, SensorDescriptor, SensorInfo, SampleFrame,
};

/// Erreur d'adaptateur.
#[derive(Debug, thiserror::Error)]
pub enum AdapterError {
    #[error("Capteur inconnu : {0}")]
    Unknown(String),
    #[error("Scan BLE impossible : {0}")]
    Scan(String),
    #[error("Connexion refusée : {0}")]
    Refused(String),
}

/// Connexion gérée — possède le flux de frames (broadcast) et les événements.
///
/// `ble_peripheral` (plateforme unique) est vidée à la fermeture : c'est ce
/// handle qui sait réutiliser la connexion BLE brute.
pub struct ConnectionHandle {
    pub descriptor: SensorDescriptor,
    pub info: Option<SensorInfo>,
    frames_tx: broadcast::Sender<SampleFrame>,
    events_tx: broadcast::Sender<AdapterEvent>,
    pub stop: Arc<AtomicBool>,
    pub tasks: Arc<Mutex<Vec<tokio::task::JoinHandle<()>>>>,
    ble_peripheral: Arc<Mutex<Option<btleplug::platform::Peripheral>>>,
}

impl ConnectionHandle {
    pub fn new(
        descriptor: SensorDescriptor,
        info: Option<SensorInfo>,
        frames_tx: broadcast::Sender<SampleFrame>,
        events_tx: broadcast::Sender<AdapterEvent>,
        stop: Arc<AtomicBool>,
        ble_peripheral: Option<btleplug::platform::Peripheral>,
    ) -> Self {
        Self {
            descriptor,
            info,
            frames_tx,
            events_tx,
            stop,
            tasks: Arc::new(Mutex::new(Vec::new())),
            ble_peripheral: Arc::new(Mutex::new(ble_peripheral)),
        }
    }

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

    /// Publie un événement sur tous les récepteurs actifs (best-effort).
    pub fn emit(&self, event: AdapterEvent) {
        let _ = self.events_tx.send(event);
    }

    /// Enregistre une tâche interne à arrêter à la fermeture.
    pub fn register_task(&self, task: tokio::task::JoinHandle<()>) {
        self.tasks.lock().unwrap().push(task);
    }

    /// Partie cloisonnée de la fermeture : tâche d'arrêt + connexion BLE.
    /// Appelée par le gestionnaire (asynchrone) pour fermer proprement.
    pub(crate) fn take_disconnect_parts(&self) -> (Option<btleplug::platform::Peripheral>, Vec<tokio::task::JoinHandle<()>>) {
        let peripheral = self.ble_peripheral.lock().unwrap().take();
        let tasks = self.tasks.lock().unwrap().drain(..).collect();
        (peripheral, tasks)
    }
}

/// Adaptateur capteur — un seul type par modèle (BLE / synthétique).
#[async_trait::async_trait]
pub trait SensorAdapter: Send + Sync + std::fmt::Debug {
    /// Découvre les capteurs présents. L'erreur est propagée (scan impossible).
    async fn discover(&self) -> Result<Vec<SensorDescriptor>, AdapterError>;

    /// Identifiant correspondant à cet adaptateur.
    fn matches_identifier(&self, identifier: &str) -> bool;

    /// Connecte ce capteur. L'identifiant doit provenir d'`discover()` (ou
    /// être égal à l'identifiant statique de l'adaptateur).
    async fn connect(&self, identifier: &str) -> Result<ConnectionHandle, AdapterError>;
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
    adapters: Vec<Arc<dyn SensorAdapter>>,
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
    pub fn new(adapters: Vec<Arc<dyn SensorAdapter>>) -> Self {
        Self {
            adapters,
            connections: Arc::new(Mutex::new(HashMap::new())),
        }
    }

    /// Identifie l'adaptateur propriétaire d'un identifiant.
    fn find_adapter(&self, identifier: &str) -> Option<Arc<dyn SensorAdapter>> {
        self.adapters
            .iter()
            .find(|a| a.matches_identifier(identifier))
            .cloned()
    }

    /// Scan de tous les adaptateurs — l'erreur d'un adaptateur avorte le scan.
    pub async fn scan(&self) -> Result<Vec<SensorDescriptor>, AdapterError> {
        let mut out: Vec<SensorDescriptor> = Vec::new();
        for adapter in &self.adapters {
            for d in adapter.discover().await? {
                if !out.iter().any(|e| e.identifier == d.identifier) {
                    out.push(d);
                }
            }
        }
        Ok(out)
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
        let handle = adapter.connect(identifier).await?;
        let state = Arc::new(ManagedConnectionState {
            descriptor: handle.descriptor.clone(),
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
        let state = {
            let mut conns = self.connections.lock().unwrap();
            conns.remove(identifier)
        };
        let Some(state) = state else {
            return Err(AdapterError::Unknown(identifier.to_string()));
        };
        state.stop.store(true, Ordering::SeqCst);
        let state_layout = {
            let handle = state.handle.lock().unwrap();
            handle.take_disconnect_parts()
        };
        let (peripheral, tasks) = state_layout;
        for task in tasks {
            task.abort();
        }
        state
            .handle
            .lock()
            .unwrap()
            .emit(AdapterEvent { kind: AdapterEventKind::Disconnected, error: None });
        if let Some(peripheral) = peripheral {
            let _ = peripheral.disconnect().await;
        }
        Ok(())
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
        let identifiers: Vec<String> = self
            .connections
            .lock()
            .unwrap()
            .keys()
            .cloned()
            .collect();
        for identifier in identifiers {
            let _ = self.disconnect(&identifier).await;
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::types::TransportType;

    #[tokio::test]
    async fn manager_disconnects() {
        #[derive(Debug)]
        struct DummyAdapter;
        #[async_trait::async_trait]
        impl SensorAdapter for DummyAdapter {
            async fn discover(&self) -> Result<Vec<SensorDescriptor>, AdapterError> {
                Ok(vec![SensorDescriptor {
                    identifier: "dummy-001".to_string(),
                    name: "Capteur fictif".to_string(),
                    transport: TransportType::Other,
                }])
            }
            fn matches_identifier(&self, identifier: &str) -> bool {
                identifier == "dummy-001"
            }
            async fn connect(&self, identifier: &str) -> Result<ConnectionHandle, AdapterError> {
                let (frames_tx, _) = broadcast::channel::<SampleFrame>(8);
                let (events_tx, _) = broadcast::channel::<AdapterEvent>(8);
                let stop = Arc::new(AtomicBool::new(false));
                Ok(ConnectionHandle::new(
                    SensorDescriptor {
                        identifier: identifier.to_string(),
                        name: "Capteur fictif".to_string(),
                        transport: TransportType::Other,
                    },
                    None,
                    frames_tx,
                    events_tx,
                    stop,
                    None,
                ))
            }
        }

        let manager = DeviceManager::new(vec![Arc::new(DummyAdapter)]);
        manager.connect("dummy-001").await.unwrap();
        manager.disconnect("dummy-001").await.unwrap();
        assert!(manager.list_connections().is_empty());
    }

    #[tokio::test]
    async fn manager_reuses_connection() {
        #[derive(Debug)]
        struct DummyAdapter;
        #[async_trait::async_trait]
        impl SensorAdapter for DummyAdapter {
            async fn discover(&self) -> Result<Vec<SensorDescriptor>, AdapterError> {
                Ok(vec![SensorDescriptor {
                    identifier: "dummy-001".to_string(),
                    name: "Capteur fictif".to_string(),
                    transport: TransportType::Other,
                }])
            }
            fn matches_identifier(&self, identifier: &str) -> bool {
                identifier == "dummy-001"
            }
            async fn connect(&self, identifier: &str) -> Result<ConnectionHandle, AdapterError> {
                let (frames_tx, _) = broadcast::channel::<SampleFrame>(8);
                let (events_tx, _) = broadcast::channel::<AdapterEvent>(8);
                let stop = Arc::new(AtomicBool::new(false));
                Ok(ConnectionHandle::new(
                    SensorDescriptor {
                        identifier: identifier.to_string(),
                        name: "Capteur fictif".to_string(),
                        transport: TransportType::Other,
                    },
                    None,
                    frames_tx,
                    events_tx,
                    stop,
                    None,
                ))
            }
        }

        let manager = DeviceManager::new(vec![Arc::new(DummyAdapter)]);
        let _ = manager.connect("dummy-001").await.unwrap();
        let _ = manager.connect("dummy-001").await.unwrap();
        assert_eq!(manager.list_connections().len(), 1);
    }
}
