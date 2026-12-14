//! Types de domaine partagés (contrat capteur → pipeline).
use serde::{Deserialize, Serialize};

/// Type de signal d'un bloc (un seul par bloc — PROTOCOL.md §2).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum DataType {
    EmgRaw,
    EmgRectified,
    EmgEnvelope,
    ImuAccel,
    ImuGyro,
}

impl std::fmt::Display for DataType {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        write!(f, "{}", serde_json::to_value(self).unwrap().as_str().unwrap_or("emg_raw"))
    }
}

/// Type de connexion capteur→client.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum TransportType {
    Ble,
    Usb,
    Serial,
    Other,
}

impl std::fmt::Display for TransportType {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        write!(f, "{}", serde_json::to_value(self).unwrap().as_str().unwrap_or("other"))
    }
}

impl From<TransportType> for String {
    fn from(t: TransportType) -> String {
        t.to_string()
    }
}

/// Spécification d'un canal exposé par le capteur.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ChannelSpec {
    pub id: String,
    pub data_type: DataType,
    pub units: String,
    pub sample_rate: f64,
}

/// Informations d'un capteur connecté.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SensorInfo {
    pub model_code: String,
    pub serial_number: Option<String>,
    pub firmware: Option<String>,
    pub channels: Vec<ChannelSpec>,
    /// Niveau de batterie (%) lu sur le service BAS à la connexion.
    /// `None` si le capteur n'expose pas BAS (ex. MyoWare) ou si la lecture a
    /// échoué — jamais inventé (AGENTS.md : aucune donnée fictive).
    #[serde(default)]
    pub battery_percent: Option<u8>,
}

/// Identifiant de découverte d'un capteur.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SensorDescriptor {
    pub identifier: String,
    pub name: String,
    pub transport: TransportType,
}

/// Une trame d'échantillons produite par l'adaptateur.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SampleFrame {
    /// canal -> échantillons
    pub values: std::collections::HashMap<String, Vec<f64>>,
    /// horloge monotone du host (ns)
    pub host_monotonic_ns: i64,
    pub device_counter: Option<i64>,
}

/// Événement émis par un adaptateur.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AdapterEvent {
    pub kind: AdapterEventKind,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub error: Option<String>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum AdapterEventKind {
    Connected,
    Disconnected,
    Error,
    Reconnecting,
}

/// Info d'une connexion gérée (exposé à l'API).
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ConnectionInfo {
    pub identifier: String,
    pub name: String,
    pub transport: TransportType,
    pub connected: bool,
    pub info: Option<SensorInfo>,
}

/// Statistiques des blocs en attente d'envoi.
#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct PendingStats {
    pub pending_blocks: u32,
    pub pending_samples: u32,
    pub pending_bytes: u64,
    pub inflight_blocks: u32,
    pub rejected_blocks: u32,
    pub acked_blocks: u32,
    pub sessions_with_unsent: Vec<String>,
}

/// État du flux device-code.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct LoginState {
    pub phase: String,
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
