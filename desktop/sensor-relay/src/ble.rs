//! Adaptateurs BLE — MyoWare 2.0 Wireless Shield (P10/P16) et MyoX (capteur
//! maison, sEMG 2 canaux + IMU 6 axes).
//!
//! Transport `btleplug` (CoreBluetooth sur macOS, BlueZ sur Linux). Les profils
//! (UUIDs, nom d'annonce, échantillonnage) sont séparés du code ; aucun ID de
//! capteur n'est en dur dans le cœur. L'adaptateur MyoX ([`EmgImuBleAdapter`],
//! codec fil inclus) vit dans [`crate::adapters`].
//!
//! Décisions héritées du POC (myo_live.py) et de P10 :
//! - filtre de découverte par préfixe du nom d'annonce (CoreBluetooth n'expose
//!   pas d'adresse MAC stable) — le service UUID n'est pas toujours visible dans
//!   la réponse de scan ;
//! - le BLE est sérialisé (`session`) : un seul scan/connexion à la fois ;
//! - l'adaptateur btleplug est persistant (un thread CoreBluetooth par
//!   process) : créé paresseusement au premier scan et conservé. C'est aussi
//!   l'instant où macOS demande la permission Bluetooth.
use std::collections::{HashMap, HashSet};
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use btleplug::api::{Central as _, Manager as _, Peripheral as _, ScanFilter};
use btleplug::platform::{Adapter, Peripheral};
use futures::StreamExt;
use tokio::sync::broadcast;
use uuid::Uuid;

use crate::adapters::{AdapterError, ConnectionHandle, SensorAdapter};
use crate::types::{
    AdapterEvent, AdapterEventKind, ChannelSpec, DataType, SensorDescriptor, SensorInfo,
    SampleFrame, TransportType,
};

/// Identifiant de modèle du capteur (P08 — utilisé pour la résolution du
/// modèle backend ; doit correspondre au catalogue, p. ex. "MyoWare 2.0").
pub const MODEL_CODE: &str = "myoware_2_0";
pub const PROFILE_NAME: &str = "MyoWare 2.0 Wireless Shield (DEV-23387, temporaire)";
/// Service BLE documenté par la lib Arduino officielle.
const SERVICE_UUID: &str = "ec3af789-2154-49f4-a9fc-bc6c88e9e930";
/// Caractéristique de données documentée (vérifiée sur le shield réel le
/// 2026-12-04 : le capteur la sélectionne, `documented: true`) ; si elle ne
/// répond pas, on retombe sur le repli POC (première caractéristique non
/// standard avec notify).
const DATA_CHARACTERISTIC_UUID: &str = "f3a56edf-8f1e-4533-93bf-5601b2e91308";
const ADVERTISEMENT_NAME_PREFIX: &str = "MyoWare";
/// Débit mesuré sur la capture réelle (2026-12-04, capteur branché) :
/// ~331 trames/s (fenêtres de 10–45 s : 320–345 Hz). Une mesure = une ligne ASCII.
const SAMPLE_RATE: f64 = 331.0;
const CHANNEL_ID: &str = "ch_01";
/// Services standards (Dispositif d'informations).
const DIS_SERVICE_UUID: &str = "0000180a-0000-1000-8000-00805f9b34fb";
const DIS_MODEL_CHAR_UUID: &str = "00002a24-0000-1000-8000-00805f9b34fb";
const DIS_SERIAL_CHAR_UUID: &str = "00002a25-0000-1000-8000-00805f9b34fb";
const DIS_FIRMWARE_CHAR_UUID: &str = "00002a26-0000-1000-8000-00805f9b34fb";
const MAX_PAYLOAD_TEXT_LENGTH: usize = 64;

/// Profil du capteur — valeurs du POC / P16, séparées du code.
#[derive(Debug, Clone, Copy)]
pub struct MyowareProfile {
    pub model_code: &'static str,
    pub name: &'static str,
    pub advertisement_name_prefix: &'static str,
    pub sample_rate: f64,
    pub channel_id: &'static str,
    pub channel_data_type: DataType,
    pub channel_units: &'static str,
    pub service_uuid: Uuid,
    pub data_characteristic_uuid: Uuid,
}

pub fn default_profile() -> MyowareProfile {
    MyowareProfile {
        model_code: MODEL_CODE,
        name: PROFILE_NAME,
        advertisement_name_prefix: ADVERTISEMENT_NAME_PREFIX,
        sample_rate: SAMPLE_RATE,
        channel_id: CHANNEL_ID,
        channel_data_type: DataType::EmgRaw,
        channel_units: "mV",
        service_uuid: parse_uuid(SERVICE_UUID),
        data_characteristic_uuid: parse_uuid(DATA_CHARACTERISTIC_UUID),
    }
}

pub(crate) fn parse_uuid(value: &str) -> Uuid {
    Uuid::parse_str(value).expect("UUID de profil invalide (constante)")
}

// -- MyoX (capteur maison : sEMG 2 canaux + IMU 6 axes) -----------------------
//
// Spécification fil : `hardware/docs/SENSOR-WIRE.md` (brouillon v0.1, figée
// pour le GATT le 2026-12-14). Les UUIDs ci-dessous sont recopiés À L'IDENTIQUE
// de la section 1.1 de ce document — à recopier à l'identique dans le firmware
// et le relay (SENSOR-WIRE.md §1.1).

/// Code modèle du MyoX — résolu contre le catalogue backend par comparaison
/// normalisée (P08) : « myox » ↔ « MyoX » (casse/séparateurs ignorés).
pub const MYOX_MODEL_CODE: &str = "myox";
pub const MYOX_PROFILE_NAME: &str = "MyoX (sEMG 2 canaux + IMU 6 axes)";
/// Préfixe du nom GAP annoncé : `MYOX-<6 hex>` (décision D14 d'ARCHITECTURE.md).
pub const MYOX_ADVERTISEMENT_NAME_PREFIX: &str = "MYOX";
/// Service custom MyoX (UUID figé 2026-12-14, SENSOR-WIRE.md §1.1).
const MYOX_SERVICE_UUID: &str = "37129cba-cf19-43c7-b9d3-5e9447bec753";
/// Caractéristique EMG_NOTIFY — trames `EMG_RAW` (notify).
const MYOX_EMG_NOTIFY_UUID: &str = "8a4758ac-1402-4c06-89b7-7c6b3796ec29";
/// Caractéristique IMU_NOTIFY — trames `IMU_ACC` / `IMU_GYRO` (notify).
const MYOX_IMU_NOTIFY_UUID: &str = "0e25e2e1-8626-440c-b6ea-a55d4f8e4dec";
/// Caractéristique LOG_NOTIFY — chunks du download `LOG_CHUNK` (notify).
const MYOX_LOG_NOTIFY_UUID: &str = "58f0d856-75f3-4ba8-bd93-080a7a46ccc1";
/// Caractéristique CTRL — commandes + accusés (write + indicate).
const MYOX_CTRL_UUID: &str = "0bcda5bb-bb42-41de-9ab2-f5bfab65aeac";
/// Services standards : Device Information (0x180A) et Battery (0x180F).
const BAS_SERVICE_UUID: &str = "0000180f-0000-1000-8000-00805f9b34fb";
const BAS_BATTERY_CHAR_UUID: &str = "00002a19-0000-1000-8000-00805f9b34fb";
/// Débits par défaut du fil (SENSOR-WIRE.md §3.1/§3.2 — batching 20 ms / 10 ms).
const MYOX_EMG_SAMPLE_RATE: f64 = 2000.0;
const MYOX_IMU_SAMPLE_RATE: f64 = 500.0;
const MYOX_EMG_BATCH_MS: u16 = 20;
const MYOX_IMU_BATCH_MS: u16 = 10;
/// Identifiants de canaux exposés au pipeline (un par signal — axes IMU séparés).
pub const MYOX_EMG_CHANNELS: [&str; 2] = ["ch_01", "ch_02"];
pub const MYOX_IMU_ACC_CHANNELS: [&str; 3] = ["imu_acc_x", "imu_acc_y", "imu_acc_z"];
pub const MYOX_IMU_GYRO_CHANNELS: [&str; 3] = ["imu_gyro_x", "imu_gyro_y", "imu_gyro_z"];

/// Profil du capteur MyoX — valeurs du fil, séparées du code.
///
/// Les échelles marquées « À VALIDER » attendent la phase 2 hardware
/// (`hardware/docs/SENSOR-WIRE.md` §8, décisions ouvertes O2/O6 d'ARCHITECTURE.md) ;
/// les valeurs par défaut sont celles du datasheet de la puce choisie
/// (IMU LSM6DSO, D13) aux plages supposées ±2 g / ±250 dps — pas une mesure.
#[derive(Debug, Clone, Copy)]
pub struct MyoxProfile {
    pub model_code: &'static str,
    pub name: &'static str,
    pub advertisement_name_prefix: &'static str,
    /// Service custom MyoX (UUIDs figés — SENSOR-WIRE.md §1.1).
    pub service_uuid: Uuid,
    pub emg_notify_uuid: Uuid,
    pub imu_notify_uuid: Uuid,
    pub log_notify_uuid: Uuid,
    pub ctrl_uuid: Uuid,
    /// Débit EMG par canal (Hz) — batch 20 ms par défaut (40 échantillons/canal).
    pub emg_sample_rate: f64,
    /// Débit IMU par flux (Hz) — batch 10 ms par défaut (5 échantillons × 3 axes).
    pub imu_sample_rate: f64,
    pub emg_batch_ms: u16,
    pub imu_batch_ms: u16,
    /// Échelle EMG : µV par LSB (int16 LE entrelacé ch0/ch1).
    /// **À VALIDER** (O6 — gain PGA ADS1299 non tranché, 6–12 cible) : la valeur
    /// 1.0 ci-dessous est un marqueur honnête (« code ADC brut »), pas une mesure.
    pub emg_uv_per_lsb: f64,
    /// Échelle accéléromètre : **mg** par LSB, par axe [x, y, z] (le fil porte
    /// des mg/LSB — SENSOR-WIRE.md §3.2 ; le bloc PROTOCOL portera des g).
    /// **À VALIDER** : 0.061 mg/LSB = plage ±2 g du LSM6DSO (supposée).
    pub acc_mg_per_lsb: [f64; 3],
    /// Échelle gyroscope : **dps** par LSB, par axe [x, y, z].
    /// **À VALIDER** : 0.00875 dps/LSB = plage ±250 dps du LSM6DSO (supposée).
    pub gyro_dps_per_lsb: [f64; 3],
    pub emg_channels: [&'static str; 2],
    pub imu_acc_channels: [&'static str; 3],
    pub imu_gyro_channels: [&'static str; 3],
}

pub fn default_myox_profile() -> MyoxProfile {
    MyoxProfile {
        model_code: MYOX_MODEL_CODE,
        name: MYOX_PROFILE_NAME,
        advertisement_name_prefix: MYOX_ADVERTISEMENT_NAME_PREFIX,
        service_uuid: parse_uuid(MYOX_SERVICE_UUID),
        emg_notify_uuid: parse_uuid(MYOX_EMG_NOTIFY_UUID),
        imu_notify_uuid: parse_uuid(MYOX_IMU_NOTIFY_UUID),
        log_notify_uuid: parse_uuid(MYOX_LOG_NOTIFY_UUID),
        ctrl_uuid: parse_uuid(MYOX_CTRL_UUID),
        emg_sample_rate: MYOX_EMG_SAMPLE_RATE,
        imu_sample_rate: MYOX_IMU_SAMPLE_RATE,
        emg_batch_ms: MYOX_EMG_BATCH_MS,
        imu_batch_ms: MYOX_IMU_BATCH_MS,
        // À VALIDER (O6) — voir la doc du champ.
        emg_uv_per_lsb: 1.0,
        // À VALIDER (O2) — plages supposées ±2 g / ±250 dps (LSM6DSO, D13).
        acc_mg_per_lsb: [0.061; 3],
        gyro_dps_per_lsb: [0.00875; 3],
        emg_channels: MYOX_EMG_CHANNELS,
        imu_acc_channels: MYOX_IMU_ACC_CHANNELS,
        imu_gyro_channels: MYOX_IMU_GYRO_CHANNELS,
    }
}

/// Adaptateur BLE MyoWare.
#[derive(Debug)]
pub struct MyowareBleAdapter {
    profile: MyowareProfile,
    scan_timeout: Duration,
    connect_timeout: Duration,
    adapter_timeout: Duration,
    identities_path: PathBuf,
    /// Adapter persistant (création paresseuse) — le daemon conserve la même
    /// connexion CoreBluetooth pour toutes les opérations BLE.
    adapter: tokio::sync::Mutex<Option<Adapter>>,
    /// Réduit les opérations BLE concurrentes (scan vs connect, etc.).
    session: tokio::sync::Mutex<()>,
    /// Identifiants découverts à la dernière découverte — pour `matches_identifier`.
    known: Mutex<HashSet<String>>,
}

impl Default for MyowareBleAdapter {
    fn default() -> Self {
        Self::new()
    }
}

impl MyowareBleAdapter {
    pub fn new() -> Self {
        Self::with_identities(crate::paths::data_dir().join("ble-identities.json"))
    }

    pub fn with_identities(identities_path: PathBuf) -> Self {
        Self {
            profile: default_profile(),
            scan_timeout: Duration::from_secs(5),
            connect_timeout: Duration::from_secs(10),
            adapter_timeout: Duration::from_secs(60),
            identities_path,
            adapter: tokio::sync::Mutex::new(None),
            session: tokio::sync::Mutex::new(()),
            known: Mutex::new(HashSet::new()),
        }
    }

    pub fn with_scan_timeout(mut self, timeout: Duration) -> Self {
        self.scan_timeout = timeout;
        self
    }

    pub fn with_connect_timeout(mut self, timeout: Duration) -> Self {
        self.connect_timeout = timeout;
        self
    }

    /// Temps max d'attente de la mise prête de l'adaptateur Bluetooth
    /// (l'invite de permission de macOS peut rester affichée sans être
    /// traitée ; sans borne, le scan resterait bloqué indéfiniment).
    pub fn with_adapter_timeout(mut self, timeout: Duration) -> Self {
        self.adapter_timeout = timeout;
        self
    }

    fn read_identities(&self) -> HashMap<String, serde_json::Value> {
        let Ok(text) = std::fs::read_to_string(&self.identities_path) else {
            return HashMap::new();
        };
        serde_json::from_str(&text).unwrap_or_default()
    }

    fn remember_identity(&self, identifier: &str, info: &SensorInfo) {
        let mut identities = self.read_identities();
        let mut entry = serde_json::Map::new();
        entry.insert("model".to_string(), serde_json::Value::String(info.model_code.clone()));
        if let Some(serial) = &info.serial_number {
            if !serial.is_empty() {
                entry.insert("serial".to_string(), serde_json::Value::String(serial.clone()));
            }
        }
        identities.insert(identifier.to_lowercase(), serde_json::Value::Object(entry));
        let payload = serde_json::to_string_pretty(&identities).unwrap_or_else(|_| "{}".to_string());
        if let Some(parent) = self.identities_path.parent() {
            let _ = std::fs::create_dir_all(parent);
        }
        if let Err(e) = std::fs::write(&self.identities_path, payload) {
            tracing::warn!(error = %e, "ble.identities_echec");
        }
    }

    /// Création (paresseuse) de l'adaptateur btleplug persistant.
    /// L'appel déclenche la permission Bluetooth de macOS. La mise prête
    /// est bornée : l'invite de permission peut rester affichée sans être
    /// traitée (refus silencieux, fenêtre ignorée) et CoreBluetooth ne
    /// l'indique jamais — sans borne, le scan resterait bloqué.
    async fn ensure_adapter(&self) -> Result<Adapter, AdapterError> {
        let mut guard = self.adapter.lock().await;
        if let Some(adapter) = guard.as_ref() {
            return Ok(adapter.clone());
        }
        let init = async {
            let manager = btleplug::platform::Manager::new().await.map_err(|e| {
                AdapterError::Scan(format!(
                    "échec de l'initialisation BLE : {e}"
                ))
            })?;
            let mut adapters = manager.adapters().await.map_err(|e| {
                AdapterError::Scan(format!(
                    "échec de l'initialisation BLE : {e}"
                ))
            })?;
            Ok::<Option<Adapter>, AdapterError>(adapters.pop())
        };
        let adapter = match tokio::time::timeout(self.adapter_timeout, init).await {
            Ok(Ok(Some(adapter))) => adapter,
            Ok(Ok(None)) => {
                return Err(AdapterError::Scan(
                    "Aucun adaptateur Bluetooth disponible".to_string(),
                ));
            }
            Ok(Err(e)) => return Err(e),
            Err(_) => {
                return Err(AdapterError::Scan(
                    "Permission Bluetooth non accordée (invite ignorée ou refusée) — autorisez Bluetooth pour EMG Agent dans Réglages Système > Confidentialité, puis nouvelle analyse.".to_string(),
                ));
            }
        };
        *guard = Some(adapter.clone());
        drop(guard);
        tracing::info!("ble.adapter_pret");
        Ok(adapter)
    }

    /// Recherche de l'adaptateur après scan + filtrage par préfixe d'annonce.
    async fn discover_with_events(&self, adapter: &Adapter) -> Result<Vec<SensorDescriptor>, AdapterError> {
        let mut events = adapter.events().await.map_err(|e| {
            AdapterError::Scan(format!("abonnement aux événements BLE impossible : {e}"))
        })?;
        adapter
            .start_scan(ScanFilter::default())
            .await
            .map_err(|e| AdapterError::Scan(format!("scan BLE impossible : {e}")))?;

        // Fenêtre de scan fixe — CoreBluetooth ne conclut pas un scan.
        let deadline = Instant::now() + self.scan_timeout;
        let mut seen: Vec<btleplug::platform::PeripheralId> = Vec::new();
        let mut seen_set = HashSet::new();
        loop {
            let remaining = deadline.saturating_duration_since(Instant::now());
            if remaining.is_zero() {
                break;
            }
            match tokio::time::timeout(remaining, events.next()).await {
                Ok(Some(btleplug::api::CentralEvent::DeviceDiscovered(id)))
                | Ok(Some(btleplug::api::CentralEvent::DeviceUpdated(id))) => {
                    if seen_set.insert(id.to_string()) {
                        seen.push(id);
                    }
                }
                Ok(Some(_)) => {}
                Ok(None) => break,
                Err(_) => break,
            }
        }
        let _ = adapter.stop_scan().await;

        let identities = self.read_identities();
        let mut out = Vec::new();
        for id in seen {
            // Uniquement les périphériques vus pendant cette fenêtre.
            let Ok(peripheral) = adapter.peripheral(&id).await else {
                continue;
            };
            let props = peripheral.properties().await.unwrap_or(None);
            let name = props
                .as_ref()
                .and_then(|p| p.local_name.clone().or(p.advertisement_name.clone()))
                .unwrap_or_default();
            if !name.starts_with(self.profile.advertisement_name_prefix) {
                continue;
            }
            let identifier = peripheral.id().to_string();
            let label = decorate_name(&identifier, &name, &identities);
            out.push(SensorDescriptor {
                identifier,
                name: label,
                transport: TransportType::Ble,
            });
        }
        Ok(out)
    }

}

#[async_trait::async_trait]
impl SensorAdapter for MyowareBleAdapter {
    async fn discover(&self) -> Result<Vec<SensorDescriptor>, AdapterError> {
        let _session = self.session.lock().await;
        let adapter = self.ensure_adapter().await?;
        let descriptors = self.discover_with_events(&adapter).await?;
        let mut known = self.known.lock().unwrap();
        known.clear();
        for descriptor in &descriptors {
            known.insert(descriptor.identifier.clone());
        }
        Ok(descriptors)
    }

    fn matches_identifier(&self, identifier: &str) -> bool {
        self.known.lock().unwrap().contains(identifier)
    }

    async fn connect(&self, identifier: &str) -> Result<ConnectionHandle, AdapterError> {
        let _session = self.session.lock().await;
        let adapter = self.ensure_adapter().await?;

        // Le périphérique doit avoir été découvert à la dernière analyse.
        let peripherals = adapter.peripherals().await.map_err(|e| {
            AdapterError::Scan(format!("liste BLE impossible : {e}"))
        })?;
        let peripheral = peripherals
            .into_iter()
            .find(|p| p.id().to_string() == identifier)
            .ok_or_else(|| AdapterError::Unknown(identifier.to_string()))?;

        // Connexion bornée (POC : timeout de connexion).
        tokio::time::timeout(self.connect_timeout, peripheral.connect())
            .await
            .map_err(|_| AdapterError::Refused(format!("connexion BLE expirée ({identifier})")))?
            .map_err(|e| AdapterError::Refused(format!("connexion BLE refusée : {e}")))?;

        peripheral.discover_services().await.map_err(|e| {
            AdapterError::Refused(format!("découverte des services impossible : {e}"))
        })?;

        // Notification : caractéristique documentée, sinon repli POC.
        let characteristic = pick_notify_characteristic(&peripheral, self.profile.data_characteristic_uuid)
            .ok_or_else(|| {
                AdapterError::Refused(
                    "Aucune caractéristique non standard « notify » trouvée sur le capteur".to_string(),
                )
            })?;
        tracing::info!(
            characteristic = %characteristic.uuid,
            documented = characteristic.uuid == self.profile.data_characteristic_uuid,
            "ble.characteristic_selectionnee"
        );
        peripheral.subscribe(&characteristic).await.map_err(|e| {
            AdapterError::Refused(format!("abonnement aux notifications impossible : {e}"))
        })?;

        let (model, serial, firmware) = read_device_information(&peripheral).await;
        tracing::info!(
            model = ?model,
            serial = ?serial,
            firmware = ?firmware,
            "ble.device_information"
        );
        let info = SensorInfo {
            model_code: model.clone().unwrap_or_else(|| self.profile.model_code.to_string()),
            serial_number: serial.clone(),
            firmware: firmware.clone(),
            channels: vec![ChannelSpec {
                id: self.profile.channel_id.to_string(),
                data_type: self.profile.channel_data_type,
                units: self.profile.channel_units.to_string(),
                sample_rate: self.profile.sample_rate,
            }],
            // MyoWare 2.0 n'expose pas de service BAS : niveau inconnu (None).
            battery_percent: None,
        };
        self.remember_identity(identifier, &info);

        let descriptor = SensorDescriptor {
            identifier: identifier.to_string(),
            name: self.profile.name.to_string(),
            transport: TransportType::Ble,
        };

        // File de broadcast pour les frames et les événements.
        let (frames_tx, _) = broadcast::channel::<SampleFrame>(256);
        let (events_tx, _) = broadcast::channel::<AdapterEvent>(64);
        let stop = Arc::new(AtomicBool::new(false));
        let handle = ConnectionHandle::new(
            descriptor.clone(),
            Some(info.clone()),
            frames_tx.clone(),
            events_tx.clone(),
            stop.clone(),
            Some(peripheral.clone()),
        );

        // Tâche de parsing des notifications → trames.
        let frame_task = {
            let frames_tx = frames_tx.clone();
            let stop = stop.clone();
            let profile = self.profile;
            let mut notifications = peripheral
                .notifications()
                .await
                .map_err(|e| AdapterError::Refused(format!("abonnement aux notifications impossible : {e}")))?;
            tokio::spawn(async move {
                let mut parsed = 0u64;
                while !stop.load(Ordering::SeqCst) {
                    match tokio::time::timeout(Duration::from_millis(100), notifications.next()).await {
                        Ok(Some(notification)) => {
                            if let Some(frame) = parse_notification(&notification.value, profile.channel_id) {
                                parsed += 1;
                                if parsed % 10000 == 0 {
                                    tracing::info!(parsed = parsed, "ble.frames_parsees");
                                }
                                let _ = frames_tx.send(frame);
                            }
                        }
                        Ok(None) => break,
                        Err(_) => continue,
                    }
                }
                tracing::info!(parsed = parsed, "ble.frame_task_terminee");
            })
        };
        handle.register_task(frame_task);

        // Tâche de surveillance : déconnexion inattendue → événement.
        // Même adaptateur PERSISTANT — l'abonnement reste local à la connexion.
        let events_task = {
            let events_tx = events_tx.clone();
            let stop = stop.clone();
            let identifier = identifier.to_string();
            match adapter.events().await {
                Ok(mut events) => Some(tokio::spawn(async move {
                    loop {
                        match events.next().await {
                            Some(btleplug::api::CentralEvent::DeviceDisconnected(id))
                                if id.to_string() == identifier =>
                            {
                                stop.store(true, Ordering::SeqCst);
                                let _ = events_tx.send(AdapterEvent {
                                    kind: AdapterEventKind::Disconnected,
                                    error: Some(
                                        "déconnexion inattendue du capteur".to_string(),
                                    ),
                                });
                                break;
                            }
                            Some(_) => {}
                            None => break,
                        }
                    }
                })),
                // Si l'abonnement échoue, la surveillance est ignorée silencieusement.
                Err(_) => None,
            }
        };
        if let Some(task) = events_task {
            handle.register_task(task);
        }

        // Événement de connexion.
        handle.emit(AdapterEvent { kind: AdapterEventKind::Connected, error: None });

        Ok(handle)
    }
}

/// Sélection de la caractéristique à notifier (P10).
///
/// Primaire : UUID documenté du profil. Repli « POC » : première caractéristique
/// non standard avec l'indicateur notify.
fn pick_notify_characteristic(
    peripheral: &Peripheral,
    documented: Uuid,
) -> Option<btleplug::api::Characteristic> {
    let services = peripheral.services();
    for service in services.iter() {
        for characteristic in service.characteristics.iter() {
            if characteristic.uuid == documented {
                return Some(characteristic.clone());
            }
        }
    }
    for service in services.iter() {
        // Ignore les services BLE standards (Generic Access/GATT).
        let sid = service.uuid.to_string();
        if sid.starts_with("00001800") || sid.starts_with("00001801") {
            continue;
        }
        for characteristic in service.characteristics.iter() {
            if characteristic
                .properties
                .contains(btleplug::api::CharPropFlags::NOTIFY)
                || characteristic
                    .properties
                    .contains(btleplug::api::CharPropFlags::INDICATE)
            {
                return Some(characteristic.clone());
            }
        }
    }
    None
}

/// Lit le modèle / série / firmware (Device Information).
/// Partagé par les adaptateurs BLE (MyoWare et MyoX).
pub(crate) async fn read_device_information(peripheral: &Peripheral) -> (Option<String>, Option<String>, Option<String>) {
    let services = peripheral.services();
    let dis = services.iter().find(|s| s.uuid == parse_uuid(DIS_SERVICE_UUID));
    let Some(dis) = dis else {
        return (None, None, None);
    };
    async fn read_char(peripheral: &Peripheral, service: &btleplug::api::Service, uuid: &str) -> Option<String> {
        let char = service
            .characteristics
            .iter()
            .find(|c| c.uuid == parse_uuid(uuid))?;
        let data = peripheral.read(char).await.ok()?;
        let text = String::from_utf8_lossy(&data).trim_matches(|c| matches!(c, '\x00' | ' ')).to_string();
        if text.is_empty() {
            None
        } else {
            Some(text)
        }
    }
    // LECTURE séquentielle (pas de gather sur async fn locales).
    let model = read_char(peripheral, dis, DIS_MODEL_CHAR_UUID).await;
    let serial = read_char(peripheral, dis, DIS_SERIAL_CHAR_UUID).await;
    let firmware = read_char(peripheral, dis, DIS_FIRMWARE_CHAR_UUID).await;
    (model, serial, firmware)
}

/// Lit le niveau de batterie (%) sur le service standard Battery (0x180F,
/// caractéristique 0x2A19 — u8, 0–100). `None` si le service est absent, la
/// lecture échoue ou la valeur sort de 0–100 — jamais inventé.
pub(crate) async fn read_battery_level(peripheral: &Peripheral) -> Option<u8> {
    let services = peripheral.services();
    let bas = services.iter().find(|s| s.uuid == parse_uuid(BAS_SERVICE_UUID));
    let Some(bas) = bas else {
        return None;
    };
    let char = bas
        .characteristics
        .iter()
        .find(|c| c.uuid == parse_uuid(BAS_BATTERY_CHAR_UUID))?;
    let data = peripheral.read(char).await.ok()?;
    match data.first() {
        Some(&percent) if percent <= 100 => Some(percent),
        _ => None,
    }
}

/// Parsing PUR d'UNE notification BLE → trame (ou None — compté, jamais silencieux).
///
/// Port du parser Python du POC : texte ASCII → float, tolère le padding
/// et les contrôles, ignore les payloads illisibles.
fn parse_notification(value: &[u8], channel_id: &str) -> Option<SampleFrame> {
    let text = String::from_utf8_lossy(value);
    let text: String = text
        .trim_matches(|c| matches!(c, '\x00' | ' ' | '\t' | '\r' | '\n' | '\x0b' | '\x0c'))
        .to_string();
    if text.is_empty() || text.len() > MAX_PAYLOAD_TEXT_LENGTH {
        return None;
    }
    let parsed: f64 = text.parse().ok()?;
    if !parsed.is_finite() {
        return None;
    }
    let mut values = HashMap::new();
    values.insert(channel_id.to_string(), vec![parsed]);
    Some(SampleFrame {
        values,
        host_monotonic_ns: monotonic_ns(),
        device_counter: None,
    })
}

/// Horloge monotonique host (ns depuis le démarrage du processus).
/// Pas d'équivalent std exact à `time.monotonic_ns()` : un instant stocké à la
/// création donne la même forme (monotone, propre au processus).
pub(crate) fn monotonic_ns() -> i64 {
    use std::sync::OnceLock;
    static START: OnceLock<std::time::Instant> = OnceLock::new();
    START.get_or_init(std::time::Instant::now).elapsed().as_nanos() as i64
}

/// Décore le nom d'affichage : annonce + numéro de série mémorisé.
/// Partagé par les adaptateurs BLE (MyoWare et MyoX).
pub(crate) fn decorate_name(address: &str, name: &str, identities: &HashMap<String, serde_json::Value>) -> String {
    let entry = identities.get(&address.to_lowercase());
    let serial = entry.and_then(|e| e.get("serial")).and_then(|s| s.as_str());
    match serial {
        Some(s) if !s.is_empty() => {
            if name.is_empty() {
                s.to_string()
            } else {
                format!("{name} ({s})")
            }
        }
        _ => name.to_string(),
    }
}

/// Cherche la notification de la caractéristique de données du profil.
/// Utilisé par les tests.
#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parse_simple_ascii_float() {
        let frame = parse_notification(b"12.34", "ch_01").unwrap();
        assert_eq!(frame.values.get("ch_01").unwrap(), &vec![12.34]);
    }

    #[test]
    fn parse_tolerates_control_chars_and_trailing_newline() {
        let frame = parse_notification(b"\x0012.34\r\n", "ch_01").unwrap();
        assert_eq!(frame.values.get("ch_01").unwrap(), &vec![12.34]);
    }

    #[test]
    fn parse_rejects_garbage() {
        assert!(parse_notification(b"", "ch_01").is_none());
        assert!(parse_notification(b"abc", "ch_01").is_none());
        assert!(parse_notification(b"NaN", "ch_01").is_none());
        assert!(parse_notification(b"1.0e5e5", "ch_01").is_none());
    }

    #[test]
    fn parse_rejects_overlong_payload() {
        let payload = vec![b'a'; 128];
        assert!(parse_notification(&payload, "ch_01").is_none());
    }

    #[test]
    fn decorate_with_serial() {
        let mut identities = HashMap::new();
        identities.insert("id-1".to_string(), serde_json::json!({"model": "myoware_2_0", "serial": "SN-0123"}));
        assert_eq!(decorate_name("id-1", "MyoWareSensor1", &identities), "MyoWareSensor1 (SN-0123)");
        assert_eq!(decorate_name("id-2", "MyoWareSensor2", &identities), "MyoWareSensor2");
    }

    #[test]
    fn profile_has_expected_fields() {
        let profile = default_profile();
        assert_eq!(profile.model_code, "myoware_2_0");
        assert_eq!(profile.advertisement_name_prefix, "MyoWare");
        assert_eq!(profile.channel_id, "ch_01");
    }

    #[test]
    fn identities_round_trip_via_tmp() {
        let dir = std::env::temp_dir().join(format!("myo-ble-test-{}", uuid::Uuid::new_v4()));
        let path = dir.join("ble-identities.json");
        std::fs::create_dir_all(&dir).unwrap();
        let adapter = MyowareBleAdapter::with_identities(path.clone());
        let info = SensorInfo {
            model_code: "myoware_2_0".to_string(),
            serial_number: Some("SN-42".to_string()),
            firmware: Some("1.0.0".to_string()),
            channels: vec![],
            battery_percent: None,
        };
        adapter.remember_identity("id-1", &info);
        let read = adapter.read_identities();
        assert_eq!(read["id-1"]["model"], "myoware_2_0");
        assert_eq!(read["id-1"]["serial"], "SN-42");
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn decorate_name_uses_name_when_no_serial() {
        let identities = HashMap::new();
        assert_eq!(decorate_name("id-1", "MyoWareSensor1", &identities), "MyoWareSensor1");
    }

    // -- MyoX (profil + UUIDs figés SENSOR-WIRE.md §1.1) -----------------------

    #[test]
    fn myox_profile_uuids_match_frozen_wire_spec() {
        // UUIDs figés le 2026-12-14 — recopiés à l'identique de
        // hardware/docs/SENSOR-WIRE.md §1.1. Toute modification ici doit être
        // répercutée dans le firmware et ce document.
        let profile = default_myox_profile();
        assert_eq!(profile.service_uuid.to_string(), "37129cba-cf19-43c7-b9d3-5e9447bec753");
        assert_eq!(profile.emg_notify_uuid.to_string(), "8a4758ac-1402-4c06-89b7-7c6b3796ec29");
        assert_eq!(profile.imu_notify_uuid.to_string(), "0e25e2e1-8626-440c-b6ea-a55d4f8e4dec");
        assert_eq!(profile.log_notify_uuid.to_string(), "58f0d856-75f3-4ba8-bd93-080a7a46ccc1");
        assert_eq!(profile.ctrl_uuid.to_string(), "0bcda5bb-bb42-41de-9ab2-f5bfab65aeac");
    }

    #[test]
    fn myox_profile_fields() {
        let profile = default_myox_profile();
        assert_eq!(profile.model_code, "myox");
        assert_eq!(profile.advertisement_name_prefix, "MYOX");
        assert_eq!(profile.emg_sample_rate, 2000.0);
        assert_eq!(profile.imu_sample_rate, 500.0);
        assert_eq!(profile.emg_batch_ms, 20);
        assert_eq!(profile.imu_batch_ms, 10);
        assert_eq!(profile.emg_channels, ["ch_01", "ch_02"]);
        assert_eq!(profile.imu_acc_channels, ["imu_acc_x", "imu_acc_y", "imu_acc_z"]);
        assert_eq!(profile.imu_gyro_channels, ["imu_gyro_x", "imu_gyro_y", "imu_gyro_z"]);
    }

    #[test]
    fn myox_model_code_resolves_catalogue_name() {
        // Pont P08 : le code du profil « myox » doit désigner l'entrée
        // catalogue « MyoX » (comparaison normalisée, casse/séparateurs ignorés).
        use crate::backend::DeviceModel;
        use crate::prep::model_matches;
        let catalogue = DeviceModel {
            id: "uuid-myox-1".to_string(),
            manufacturer: Some("EMG".to_string()),
            name: Some("MyoX".to_string()),
            temporary: false,
        };
        assert!(model_matches("myox", &catalogue));
        assert!(model_matches("MyoX", &catalogue));
        assert!(!model_matches("myox", &DeviceModel {
            id: "uuid-x".to_string(),
            manufacturer: Some("SparkFun".to_string()),
            name: Some("MyoWare 2.0".to_string()),
            temporary: true,
        }));
    }
}
