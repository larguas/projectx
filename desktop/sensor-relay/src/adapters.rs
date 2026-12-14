//! Adaptateurs capteurs (P10/P16).
//!
//! `DeviceManager` est le registre central : il découvre les capteurs
//! (scan), les connecte (connect) et les ferme (disconnect). Adaptateurs de
//! production : [`MyowareBleAdapter`] (BLE / CoreBluetooth, voir
//! [`crate::ble`]) et [`EmgImuBleAdapter`] (MyoX maison — codec fil
//! SENSOR-WIRE.md inclus, plus bas dans ce fichier). L'adaptateur synthétique
//! n'est disponible qu'en test et n'est jamais utilisé au runtime — le daemon
//! ne retombe jamais dessus.
use std::collections::{HashMap, HashSet};
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use futures::StreamExt;
use tokio::sync::broadcast;

use btleplug::api::{Central as _, Manager as _, Peripheral as _, ScanFilter};
use btleplug::platform::{Adapter, Peripheral};
use uuid::Uuid;

use crate::ble::{default_myox_profile, MyoxProfile};
use crate::types::{
    AdapterEvent, AdapterEventKind, ChannelSpec, DataType, SensorDescriptor, SensorInfo,
    SampleFrame, TransportType,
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

// ============================================================================
// MyoX — codec fil (SENSOR-WIRE.md §2–§4) + adaptateur BLE
// ============================================================================
//
// Chaque notification GATT = une trame complète (§1.1). Trame (§2) :
// `[sync A5 5A][type u8][seq u32 LE][ts µs u32 LE][len u16 LE][payload][crc u16 LE]`
// — CRC16-CCITT-FALSE sur `type` → fin de `payload`. `seq` par type de trame
// (§4.1) ; trous = pertes détectables (§4.2) ; `ts` u32 µs avec rebouclage
// ≈ 71,6 min (§4.3). Types (§3) : 0x01 EMG_RAW, 0x02 IMU_ACC, 0x03 IMU_GYRO,
// 0x10 LOG_CHUNK, 0x20 STATUS, 0xF0 EVENT ; les types inconnus sont ignorés
// MAIS comptés. Aucune perte silencieuse (AGENTS.md) : chaque catégorie de
// rejet est comptée et journalisée.

/// Synchro de trame (SENSOR-WIRE.md §2).
pub const MYOX_SYNC: [u8; 2] = [0xA5, 0x5A];
/// Taille de l'en-tête : sync(2) + type(1) + seq(4) + ts(4) + len(2).
pub const MYOX_HEADER_LEN: usize = 13;
/// Taille du CRC en fin de trame.
pub const MYOX_CRC_LEN: usize = 2;

// Types de trames (§3).
pub const MYOX_TYPE_EMG_RAW: u8 = 0x01;
pub const MYOX_TYPE_IMU_ACC: u8 = 0x02;
pub const MYOX_TYPE_IMU_GYRO: u8 = 0x03;
pub const MYOX_TYPE_LOG_CHUNK: u8 = 0x10;
pub const MYOX_TYPE_STATUS: u8 = 0x20;
pub const MYOX_TYPE_EVENT: u8 = 0xF0;

/// CRC16-CCITT-FALSE (poly 0x1021, init 0xFFFF, sans réflexion) — calculé sur
/// `type` → fin de `payload` (SENSOR-WIRE.md §2). Vecteur de contrôle standard :
/// `myox_crc16(b"123456789") == 0x29B1`.
pub fn myox_crc16(data: &[u8]) -> u16 {
    let mut crc: u16 = 0xFFFF;
    for &byte in data {
        crc ^= (byte as u16) << 8;
        for _ in 0..8 {
            if crc & 0x8000 != 0 {
                crc = (crc << 1) ^ 0x1021;
            } else {
                crc <<= 1;
            }
        }
    }
    crc
}

/// Trame décodée (champs d'en-tête + payload brut).
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct MyoxFrame {
    pub frame_type: u8,
    pub seq: u32,
    pub ts_us: u32,
    pub payload: Vec<u8>,
}

/// Résultat du balayage d'un tampon de notification.
#[derive(Debug, Default)]
pub struct MyoxScanResult {
    /// Trames valides (CRC OK), dans l'ordre.
    pub frames: Vec<MyoxFrame>,
    /// Trames rejetées (CRC invalide ou tronquée) — comptées, jamais silencieuses.
    pub invalid_frames: u64,
    /// Octets ignorés avant resynchronisation (déchets avant un marqueur `A5 5A`).
    pub resync_bytes: u64,
}

/// Balaye un tampon et extrait toutes les trames valides.
///
/// Une notification GATT porte normalement UNE trame (§1.1), mais le balayage
/// tolère plusieurs trames par tampon et se resynchronise après tout déchet :
/// une donnée corrompue ne doit jamais emporter la suite du flux. Toute trame
/// dont le CRC est invalide ou dont le payload est tronqué est comptée
/// (`invalid_frames`) et le balayage reprend au prochain marqueur de synchro.
pub fn myox_scan_frames(buf: &[u8]) -> MyoxScanResult {
    let mut out = MyoxScanResult::default();
    let mut pos = 0usize;
    while pos < buf.len() {
        // Recherche du prochain marqueur de synchro.
        let Some(sync_offset) = find_sync(buf, pos) else {
            out.resync_bytes += (buf.len() - pos) as u64;
            break;
        };
        if sync_offset > pos {
            out.resync_bytes += (sync_offset - pos) as u64;
            pos = sync_offset;
        }
        let rest = &buf[pos..];
        if rest.len() < MYOX_HEADER_LEN {
            // En-tête tronqué : impossible de lire `len` — trame perdue.
            out.invalid_frames += 1;
            break;
        }
        let frame_type = rest[2];
        let seq = u32::from_le_bytes([rest[3], rest[4], rest[5], rest[6]]);
        let ts_us = u32::from_le_bytes([rest[7], rest[8], rest[9], rest[10]]);
        let len = u16::from_le_bytes([rest[11], rest[12]]) as usize;
        let total = MYOX_HEADER_LEN + len + MYOX_CRC_LEN;
        if rest.len() < total {
            // Payload/CRC tronqué : on n'importe pas `len` (potentiellement
            // corrompu) — resynchronisation au prochain marqueur.
            out.invalid_frames += 1;
            pos += 1;
            continue;
        }
        let payload = &rest[MYOX_HEADER_LEN..MYOX_HEADER_LEN + len];
        let crc_bytes = &rest[MYOX_HEADER_LEN + len..total];
        let crc = u16::from_le_bytes([crc_bytes[0], crc_bytes[1]]);
        // CRC calculé sur `type` → fin de `payload` (§2).
        if myox_crc16(&rest[2..MYOX_HEADER_LEN + len]) != crc {
            out.invalid_frames += 1;
            pos += 1;
            continue;
        }
        out.frames.push(MyoxFrame {
            frame_type,
            seq,
            ts_us,
            payload: payload.to_vec(),
        });
        pos += total;
    }
    out
}

/// Position du prochain marqueur `A5 5A` à partir de `from`.
fn find_sync(buf: &[u8], from: usize) -> Option<usize> {
    (from..buf.len().saturating_sub(1)).find(|&i| buf[i] == MYOX_SYNC[0] && buf[i + 1] == MYOX_SYNC[1])
}

/// Classification d'un `seq` (SENSOR-WIRE.md §4.1–§4.2).
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum MyoxSeqVerdict {
    /// Première trame de ce type — référence établie.
    First,
    /// Progression normale (seq = précédent + 1, rebouclage u32 inclus).
    Fresh,
    /// Doublon (seq déjà vu) — ignoré et compté (§4.2).
    Duplicate,
    /// Trou de séquence : `missing_frames` trames perdues entre la précédente
    /// et celle-ci (pertes capteur → client, déclarées en `dropped_samples`).
    Gap { missing_frames: u64 },
    /// Grand saut arrière (distance ≥ 2^31) — ambigu (reconnexion ? référence
    /// ré-établie sans compter de perte ; le `seq` redémarre à 0 à la remise
    /// sous tension, §4.1).
    Rebase,
}

/// Suivi de séquence **par type de trame** (§4.1). Le `seq` est un u32 qui
/// débord : les distances sont calculées en arithmétique modulo 2^32.
#[derive(Debug, Default)]
pub struct MyoxSeqTracker {
    last_seen: HashMap<u8, u32>,
}

impl MyoxSeqTracker {
    /// Classe `seq` pour `frame_type` et met à jour la référence.
    pub fn observe(&mut self, frame_type: u8, seq: u32) -> MyoxSeqVerdict {
        let Some(&last) = self.last_seen.get(&frame_type) else {
            self.last_seen.insert(frame_type, seq);
            return MyoxSeqVerdict::First;
        };
        let distance = u64::from(seq.wrapping_sub(last));
        match distance {
            0 => MyoxSeqVerdict::Duplicate,
            1 => {
                self.last_seen.insert(frame_type, seq);
                MyoxSeqVerdict::Fresh
            }
            // Avant-probabilité bornée : au-delà de 2^31, un saut arrière
            // ambigu est plus plausible qu'un trou réel (§4.1 « débordement géré »).
            d if d < (1u64 << 31) => {
                self.last_seen.insert(frame_type, seq);
                MyoxSeqVerdict::Gap { missing_frames: d - 1 }
            }
            _ => {
                self.last_seen.insert(frame_type, seq);
                MyoxSeqVerdict::Rebase
            }
        }
    }
}

/// Suivi de l'horloge capteur : `ts` u32 µs, rebouclage ≈ 71,6 min (§4.3).
/// La reprise est détectée (`ts` en diminution) et la référence rebasée ; le
/// compteur de rebouclages est exposé pour diagnostic (le recalage d'horloge
/// `SET_TIME` est phase 2 — SENSOR-WIRE.md §5).
#[derive(Debug, Default)]
pub struct MyoxClockTracker {
    last_ts_us: Option<u32>,
    /// Rebouclages détectés (ts en diminution).
    pub wraps: u64,
}

impl MyoxClockTracker {
    /// Observe un `ts` ; retourne `true` si ce `ts` marque un rebouclage.
    pub fn observe(&mut self, ts_us: u32) -> bool {
        let wrapped = self.last_ts_us.is_some_and(|last| ts_us < last);
        if wrapped {
            self.wraps += 1;
        }
        self.last_ts_us = Some(ts_us);
        wrapped
    }
}

/// Décode un payload `EMG_RAW` (§3.1) : int16 LE entrelacés
/// `[ch0_s0, ch1_s0, ch0_s1, ch1_s1, …]` → valeurs µV par canal via l'échelle
/// du profil. Retourne (ch0, ch1, octets orphelins) — un nombre impair de
/// paires est une trame malformée : les octets orphelins sont comptés par
/// l'appelant, jamais jetés silencieusement.
pub fn myox_decode_emg(payload: &[u8], uv_per_lsb: f64) -> (Vec<f64>, Vec<f64>, usize) {
    let pairs = payload.len() / 4;
    let mut ch0 = Vec::with_capacity(pairs);
    let mut ch1 = Vec::with_capacity(pairs);
    for i in 0..pairs {
        let raw0 = i16::from_le_bytes([payload[4 * i], payload[4 * i + 1]]) as f64;
        let raw1 = i16::from_le_bytes([payload[4 * i + 2], payload[4 * i + 3]]) as f64;
        ch0.push(raw0 * uv_per_lsb);
        ch1.push(raw1 * uv_per_lsb);
    }
    (ch0, ch1, payload.len() - 4 * pairs)
}

/// Décode un payload `IMU_ACC`/`IMU_GYRO` (§3.2) : 3×int16 LE par échantillon
/// `[ax, ay, az]` concaténés dans l'ordre temporel → un vecteur par axe.
/// Échelles du profil : mg/LSB (accéléro — `to_g` convertit en g) ou dps/LSB
/// (gyro). Retourne (axes, octets orphelins — malformé si ≠ 0).
pub fn myox_decode_imu(payload: &[u8], scale_per_lsb: [f64; 3], to_g: bool) -> (Vec<Vec<f64>>, usize) {
    let samples = payload.len() / 6;
    let mut axes: Vec<Vec<f64>> = (0..3).map(|_| Vec::with_capacity(samples)).collect();
    for i in 0..samples {
        for axis in 0..3 {
            let raw = i16::from_le_bytes([payload[6 * i + 2 * axis], payload[6 * i + 2 * axis + 1]]) as f64;
            let value = raw * scale_per_lsb[axis];
            axes[axis].push(if to_g { value / 1000.0 } else { value });
        }
    }
    (axes, payload.len() - 6 * samples)
}

/// Décodeur de flux complet : tampons de notification → [`SampleFrame`], avec
/// suivi de séquence/horloge et comptage exhaustif des pertes (§4, AGENTS.md —
/// aucune perte silencieuse). Les trames de download/log (`LOG_CHUNK`), d'état
/// (`STATUS`) et d'événement (`EVENT`) ne produisent pas de frames : elles sont
/// comptées (leurs formats payloads sont phase 2/4 — SENSOR-WIRE.md §5–§6).
#[derive(Debug)]
pub struct MyoxStreamDecoder {
    profile: MyoxProfile,
    seq: MyoxSeqTracker,
    clock: MyoxClockTracker,
    /// Trames de données valides décodées (EMG/IMU).
    pub frames_ok: u64,
    /// Trames rejetées (CRC invalide ou tronquée).
    pub invalid_frames: u64,
    /// Octets ignorés avant resynchronisation.
    pub resync_bytes: u64,
    /// Trames de types réservés/inconnus (comptées, ignorées — §3).
    pub unknown_types: u64,
    /// Trames perdues détectées par trou de `seq` (§4.2).
    pub missing_frames: u64,
    /// Échantillons (valeurs) perdus estimés — d'après la longueur des trames
    /// au moment du trou (approximation documentée, §4.2).
    pub dropped_samples: u64,
    /// Doublons ignorés (§4.2).
    pub duplicates: u64,
    /// Rebouclages d'horloge capteur détectés (§4.3).
    pub clock_wraps: u64,
    /// Trames `LOG_CHUNK` reçues (download non implémenté — phase 2).
    pub log_chunks: u64,
    /// Trames `STATUS` reçues (format payload phase 4).
    pub status_frames: u64,
    /// Trames `EVENT` reçues (codes phase 4).
    pub event_frames: u64,
    /// Payloads malformés (EMG non multiple de 4 o, IMU non multiple de 6 o).
    pub malformed_payloads: u64,
}

impl MyoxStreamDecoder {
    pub fn new(profile: MyoxProfile) -> Self {
        Self {
            profile,
            seq: MyoxSeqTracker::default(),
            clock: MyoxClockTracker::default(),
            frames_ok: 0,
            invalid_frames: 0,
            resync_bytes: 0,
            unknown_types: 0,
            missing_frames: 0,
            dropped_samples: 0,
            duplicates: 0,
            clock_wraps: 0,
            log_chunks: 0,
            status_frames: 0,
            event_frames: 0,
            malformed_payloads: 0,
        }
    }

    /// Nourrit le décodeur avec un tampon de notification ; retourne les frames
    /// de données décodées (EMG_RAW / IMU_ACC / IMU_GYRO), dans l'ordre.
    pub fn feed(&mut self, buf: &[u8]) -> Vec<SampleFrame> {
        let scanned = myox_scan_frames(buf);
        self.invalid_frames += scanned.invalid_frames;
        self.resync_bytes += scanned.resync_bytes;
        let mut out = Vec::new();
        for frame in scanned.frames {
            // Horloge observée pour toute trame (y compris non données).
            if self.clock.observe(frame.ts_us) {
                self.clock_wraps = self.clock.wraps;
                tracing::debug!(wraps = self.clock_wraps, "myox.horloge_rebouclee");
            }
            match frame.frame_type {
                MYOX_TYPE_EMG_RAW => self.decode_emg(frame, &mut out),
                MYOX_TYPE_IMU_ACC => self.decode_imu(frame, MYOX_TYPE_IMU_ACC, true, &mut out),
                MYOX_TYPE_IMU_GYRO => self.decode_imu(frame, MYOX_TYPE_IMU_GYRO, false, &mut out),
                MYOX_TYPE_LOG_CHUNK => self.log_chunks += 1,
                MYOX_TYPE_STATUS => self.status_frames += 1,
                MYOX_TYPE_EVENT => self.event_frames += 1,
                _ => self.unknown_types += 1,
            }
        }
        out
    }

    /// Résumé textuel des compteurs (journalisé à l'arrêt de la tâche).
    pub fn summary(&self) -> String {
        format!(
            "frames_ok={frames} invalid={invalid} resync_o={resync} inconnus={unknown} \
             trous={gaps} pertes_echantillons={dropped} doublons={dups} \
             rebouclages_horloge={wraps} log_chunks={logs} status={status} events={events} \
             payloads_malformes={malformed}",
            frames = self.frames_ok,
            invalid = self.invalid_frames,
            resync = self.resync_bytes,
            unknown = self.unknown_types,
            gaps = self.missing_frames,
            dropped = self.dropped_samples,
            dups = self.duplicates,
            wraps = self.clock_wraps,
            logs = self.log_chunks,
            status = self.status_frames,
            events = self.event_frames,
            malformed = self.malformed_payloads,
        )
    }

    fn decode_emg(&mut self, frame: MyoxFrame, out: &mut Vec<SampleFrame>) {
        let per_channel = (frame.payload.len() / 4) as u64;
        if !self.accept_seq(MYOX_TYPE_EMG_RAW, frame.seq, per_channel * 2) {
            return;
        }
        let (ch0, ch1, trailing) = myox_decode_emg(&frame.payload, self.profile.emg_uv_per_lsb);
        if trailing > 0 {
            self.malformed_payloads += 1;
        }
        let mut values = HashMap::new();
        values.insert(self.profile.emg_channels[0].to_string(), ch0);
        values.insert(self.profile.emg_channels[1].to_string(), ch1);
        self.frames_ok += 1;
        out.push(SampleFrame {
            values,
            host_monotonic_ns: crate::ble::monotonic_ns(),
            device_counter: Some(i64::from(frame.seq)),
        });
    }

    fn decode_imu(&mut self, frame: MyoxFrame, frame_type: u8, to_g: bool, out: &mut Vec<SampleFrame>) {
        let per_axis = (frame.payload.len() / 6) as u64;
        if !self.accept_seq(frame_type, frame.seq, per_axis * 3) {
            return;
        }
        let scale = if to_g { self.profile.acc_mg_per_lsb } else { self.profile.gyro_dps_per_lsb };
        let (axes, trailing) = myox_decode_imu(&frame.payload, scale, to_g);
        if trailing > 0 {
            self.malformed_payloads += 1;
        }
        let channels = if to_g {
            self.profile.imu_acc_channels
        } else {
            self.profile.imu_gyro_channels
        };
        let mut values = HashMap::new();
        for (axis, channel_id) in channels.iter().enumerate() {
            values.insert(channel_id.to_string(), axes[axis].clone());
        }
        self.frames_ok += 1;
        out.push(SampleFrame {
            values,
            host_monotonic_ns: crate::ble::monotonic_ns(),
            device_counter: Some(i64::from(frame.seq)),
        });
    }

    /// Applique le verdict de séquence : les doublons sont ignorés (retour
    /// `false`, comptés), les trous comptés et journalisés (aucune perte
    /// silencieuse). `values_in_frame` = nombre de valeurs que porte une trame
    /// de ce type (2 canaux × échantillons pour EMG, 3 axes × échantillons
    /// pour IMU) — sert estimer les échantillons perdus d'un trou.
    fn accept_seq(&mut self, frame_type: u8, seq: u32, values_in_frame: u64) -> bool {
        match self.seq.observe(frame_type, seq) {
            MyoxSeqVerdict::Duplicate => {
                self.duplicates += 1;
                false
            }
            MyoxSeqVerdict::Gap { missing_frames } => {
                self.missing_frames += missing_frames;
                let dropped = missing_frames.saturating_mul(values_in_frame);
                self.dropped_samples += dropped;
                tracing::warn!(
                    frame_type = frame_type,
                    seq = seq,
                    missing_frames = missing_frames,
                    dropped_samples = dropped,
                    total_dropped = self.dropped_samples,
                    "myox.perte_detectee_seq"
                );
                true
            }
            MyoxSeqVerdict::Rebase => {
                tracing::info!(frame_type = frame_type, seq = seq, "myox.seq_rebase");
                true
            }
            MyoxSeqVerdict::First | MyoxSeqVerdict::Fresh => true,
        }
    }
}

/// Adaptateur BLE MyoX (capteur maison : sEMG 2 canaux + IMU 6 axes).
///
/// Découverte filtrée par préfixe de nom `MYOX` (SENSOR-WIRE.md §1.1 — D14) ;
/// connexion, découverte des services, abonnement EMG_NOTIFY + IMU_NOTIFY ;
/// lecture DIS (série/modèle/firmware) et BAS (batterie) à la connexion.
///
/// LOG_NOTIFY (download) et CTRL (commandes write+indicate) ne sont PAS
/// souscrits : le format des commandes (`START_ACQ`, `SET_RATES`, `SET_TIME`…)
/// et des chunks de log est phase 2 (SENSOR-WIRE.md §5–§6). Les trames
/// `STATUS`/`EVENT` qui arriveraient sur les canaux notify sont comptées.
#[derive(Debug)]
pub struct EmgImuBleAdapter {
    profile: MyoxProfile,
    scan_timeout: Duration,
    connect_timeout: Duration,
    adapter_timeout: Duration,
    identities_path: PathBuf,
    /// Adaptateur btleplug persistant (création paresseuse) — même raisonnement
    /// que [`crate::ble::MyowareBleAdapter`] (permission macOS au premier scan).
    adapter: tokio::sync::Mutex<Option<Adapter>>,
    /// Sérialise les opérations BLE (scan vs connect).
    session: tokio::sync::Mutex<()>,
    /// Identifiants découverts à la dernière découverte — pour `matches_identifier`.
    known: Mutex<HashSet<String>>,
}

impl Default for EmgImuBleAdapter {
    fn default() -> Self {
        Self::new()
    }
}

impl EmgImuBleAdapter {
    pub fn new() -> Self {
        Self::with_identities(crate::paths::data_dir().join("ble-identities.json"))
    }

    pub fn with_identities(identities_path: PathBuf) -> Self {
        Self {
            profile: default_myox_profile(),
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
    async fn ensure_adapter(&self) -> Result<Adapter, AdapterError> {
        let mut guard = self.adapter.lock().await;
        if let Some(adapter) = guard.as_ref() {
            return Ok(adapter.clone());
        }
        let init = async {
            let manager = btleplug::platform::Manager::new().await.map_err(|e| {
                AdapterError::Scan(format!("échec de l'initialisation BLE : {e}"))
            })?;
            let mut adapters = manager.adapters().await.map_err(|e| {
                AdapterError::Scan(format!("échec de l'initialisation BLE : {e}"))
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
                    "Permission Bluetooth non accordée (invite ignorée ou refusée) — autorisez Bluetooth pour EMG Agent, puis nouvelle analyse.".to_string(),
                ));
            }
        };
        *guard = Some(adapter.clone());
        drop(guard);
        tracing::info!("ble.adapter_pret");
        Ok(adapter)
    }

    /// Scan + filtrage par préfixe d'annonce `MYOX`.
    async fn discover_with_events(&self, adapter: &Adapter) -> Result<Vec<SensorDescriptor>, AdapterError> {
        let mut events = adapter.events().await.map_err(|e| {
            AdapterError::Scan(format!("abonnement aux événements BLE impossible : {e}"))
        })?;
        adapter
            .start_scan(ScanFilter::default())
            .await
            .map_err(|e| AdapterError::Scan(format!("scan BLE impossible : {e}")))?;

        // Fenêtre de scan fixe — CoreBluetooth/BlueZ ne concluent pas un scan.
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
            let Ok(peripheral) = adapter.peripheral(&id).await else {
                continue;
            };
            let props = peripheral.properties().await.unwrap_or(None);
            let name = props
                .as_ref()
                .and_then(|p| p.local_name.clone().or(p.advertisement_name.clone()))
                .unwrap_or_default();
            // Préfixe MYOX (§1.1, D14) — les autres périphériques sont ignorés.
            if !name.starts_with(self.profile.advertisement_name_prefix) {
                continue;
            }
            let identifier = peripheral.id().to_string();
            let label = crate::ble::decorate_name(&identifier, &name, &identities);
            out.push(SensorDescriptor {
                identifier,
                name: label,
                transport: TransportType::Ble,
            });
        }
        Ok(out)
    }

    /// Sélection stricte d'une caractéristique par UUID figé (pas de repli :
    /// les UUIDs MyoX sont figés le 2026-12-14 — SENSOR-WIRE.md §1.1).
    fn find_characteristic(peripheral: &Peripheral, uuid: Uuid, label: &str) -> Result<btleplug::api::Characteristic, AdapterError> {
        for service in peripheral.services().iter() {
            for characteristic in service.characteristics.iter() {
                if characteristic.uuid == uuid {
                    return Ok(characteristic.clone());
                }
            }
        }
        Err(AdapterError::Refused(format!(
            "caractéristique « {label} » (UUID {}) absente du capteur MyoX",
            uuid
        )))
    }

    /// Canaux exposés au pipeline : 2 EMG (@ 2000 Hz, µV) + 6 IMU par axe
    /// (@ 500 Hz — g pour l'accéléro, dps pour le gyro). Un canal par signal :
    /// les axes IMU entrelacés sur le fil sont séparés au décodage.
    fn channel_specs(&self) -> Vec<ChannelSpec> {
        let mut channels = Vec::new();
        for id in self.profile.emg_channels {
            channels.push(ChannelSpec {
                id: id.to_string(),
                data_type: DataType::EmgRaw,
                units: "uV".to_string(),
                sample_rate: self.profile.emg_sample_rate,
            });
        }
        for id in self.profile.imu_acc_channels {
            channels.push(ChannelSpec {
                id: id.to_string(),
                data_type: DataType::ImuAccel,
                units: "g".to_string(),
                sample_rate: self.profile.imu_sample_rate,
            });
        }
        for id in self.profile.imu_gyro_channels {
            channels.push(ChannelSpec {
                id: id.to_string(),
                data_type: DataType::ImuGyro,
                units: "dps".to_string(),
                sample_rate: self.profile.imu_sample_rate,
            });
        }
        channels
    }
}

#[async_trait::async_trait]
impl SensorAdapter for EmgImuBleAdapter {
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

        // Connexion bornée (même contrat que MyoWare).
        tokio::time::timeout(self.connect_timeout, peripheral.connect())
            .await
            .map_err(|_| AdapterError::Refused(format!("connexion BLE expirée ({identifier})")))?
            .map_err(|e| AdapterError::Refused(format!("connexion BLE refusée : {e}")))?;

        peripheral.discover_services().await.map_err(|e| {
            AdapterError::Refused(format!("découverte des services impossible : {e}"))
        })?;

        // Souscription EMG_NOTIFY + IMU_NOTIFY (UUIDs figés — sélection stricte).
        let emg_char = Self::find_characteristic(&peripheral, self.profile.emg_notify_uuid, "EMG_NOTIFY")?;
        let imu_char = Self::find_characteristic(&peripheral, self.profile.imu_notify_uuid, "IMU_NOTIFY")?;
        for characteristic in [&emg_char, &imu_char] {
            peripheral.subscribe(characteristic).await.map_err(|e| {
                AdapterError::Refused(format!("abonnement aux notifications impossible : {e}"))
            })?;
        }
        tracing::info!(
            emg = %emg_char.uuid,
            imu = %imu_char.uuid,
            "myox.characteristiques_abonnees"
        );

        // Identification réelle (corrige la lacune MyoWare) : DIS + BAS.
        let (model, serial, firmware) = crate::ble::read_device_information(&peripheral).await;
        let battery = crate::ble::read_battery_level(&peripheral).await;
        tracing::info!(
            dis_model = ?model,
            serial = ?serial,
            firmware = ?firmware,
            battery_percent = ?battery,
            "myox.device_information"
        );
        // model_code = code du profil (« myox ») — stable et résoluble contre le
        // catalogue ; la chaîne DIS (libre côté firmware) est journalisée mais
        // n'est pas utilisée comme code modèle (risque de non-résolution P08).
        let info = SensorInfo {
            model_code: self.profile.model_code.to_string(),
            serial_number: serial.clone(),
            firmware,
            channels: self.channel_specs(),
            battery_percent: battery,
        };
        self.remember_identity(identifier, &info);

        let descriptor = SensorDescriptor {
            identifier: identifier.to_string(),
            name: self.profile.name.to_string(),
            transport: TransportType::Ble,
        };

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

        // Tâche de décodage : notifications → codec fil → frames.
        let frame_task = {
            let frames_tx = frames_tx.clone();
            let stop = stop.clone();
            let profile = self.profile;
            let mut notifications = peripheral
                .notifications()
                .await
                .map_err(|e| AdapterError::Refused(format!("abonnement aux notifications impossible : {e}")))?;
            tokio::spawn(async move {
                let mut decoder = MyoxStreamDecoder::new(profile);
                while !stop.load(Ordering::SeqCst) {
                    match tokio::time::timeout(Duration::from_millis(100), notifications.next()).await {
                        Ok(Some(notification)) => {
                            for frame in decoder.feed(&notification.value) {
                                // Best-effort comme MyoWare : sans abonné, la
                                // frame n'est pas stockée (l'acquisition n'est
                                // pas démarrée — pas de perte de séance).
                                let _ = frames_tx.send(frame);
                            }
                            // Résumé périodique (toutes les 1000 frames décodées).
                            if decoder.frames_ok > 0 && decoder.frames_ok.is_multiple_of(1000) {
                                tracing::info!(summary = %decoder.summary(), "myox.decoder_resume");
                            }
                        }
                        Ok(None) => break,
                        Err(_) => continue,
                    }
                }
                // Résumé final : toutes les pertes sont nommées (AGENTS.md).
                tracing::info!(summary = %decoder.summary(), "myox.frame_task_terminee");
            })
        };
        handle.register_task(frame_task);

        // Tâche de surveillance : déconnexion inattendue → événement.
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

        handle.emit(AdapterEvent { kind: AdapterEventKind::Connected, error: None });

        Ok(handle)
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

    // -- MyoX : codec fil (SENSOR-WIRE.md §2–§4) --------------------------------

    /// Construit une trame valide (CRC correct) pour les tests.
    fn build_frame(frame_type: u8, seq: u32, ts_us: u32, payload: &[u8]) -> Vec<u8> {
        let mut buf = vec![MYOX_SYNC[0], MYOX_SYNC[1], frame_type];
        buf.extend_from_slice(&seq.to_le_bytes());
        buf.extend_from_slice(&ts_us.to_le_bytes());
        buf.extend_from_slice(&(payload.len() as u16).to_le_bytes());
        buf.extend_from_slice(payload);
        let crc = myox_crc16(&buf[2..]);
        buf.extend_from_slice(&crc.to_le_bytes());
        buf
    }

    fn i16_payload(values: &[i16]) -> Vec<u8> {
        values.iter().flat_map(|v| v.to_le_bytes()).collect()
    }

    #[test]
    fn crc16_ccitt_false_standard_vector() {
        // Vecteur de contrôle standard du CRC16-CCITT-FALSE (poly 0x1021,
        // init 0xFFFF, sans réflexion).
        assert_eq!(myox_crc16(b"123456789"), 0x29B1);
        assert_eq!(myox_crc16(b""), 0xFFFF);
    }

    #[test]
    fn scan_extracts_valid_frame() {
        let payload = i16_payload(&(0..8).collect::<Vec<i16>>());
        let buf = build_frame(MYOX_TYPE_EMG_RAW, 42, 123456, &payload);
        let result = myox_scan_frames(&buf);
        assert_eq!(result.invalid_frames, 0);
        assert_eq!(result.resync_bytes, 0);
        assert_eq!(result.frames.len(), 1);
        let frame = &result.frames[0];
        assert_eq!(frame.frame_type, MYOX_TYPE_EMG_RAW);
        assert_eq!(frame.seq, 42);
        assert_eq!(frame.ts_us, 123456);
        assert_eq!(frame.payload, payload);
    }

    #[test]
    fn scan_rejects_bad_crc() {
        let payload = vec![0u8; 4];
        let mut buf = build_frame(MYOX_TYPE_EMG_RAW, 0, 0, &payload);
        let last = buf.len() - 1;
        buf[last] ^= 0xFF; // CRC corrompu
        let result = myox_scan_frames(&buf);
        assert!(result.frames.is_empty());
        assert_eq!(result.invalid_frames, 1);
    }

    #[test]
    fn scan_rejects_truncated_header() {
        let buf = vec![MYOX_SYNC[0], MYOX_SYNC[1], MYOX_TYPE_EMG_RAW, 0, 0];
        let result = myox_scan_frames(&buf);
        assert!(result.frames.is_empty());
        assert_eq!(result.invalid_frames, 1);
    }

    #[test]
    fn scan_resyncs_after_truncated_frame() {
        let payload = i16_payload(&[7, 7, 7, 7]);
        let good = build_frame(MYOX_TYPE_IMU_ACC, 1, 100, &payload);
        // Trame corrompue : déclare len=200 mais le tampon est tronqué —
        // `len` n'est pas importé, le balayage se resynchronise.
        let mut truncated = vec![MYOX_SYNC[0], MYOX_SYNC[1], MYOX_TYPE_IMU_ACC];
        truncated.extend_from_slice(&9u32.to_le_bytes());
        truncated.extend_from_slice(&200u32.to_le_bytes());
        truncated.extend_from_slice(&200u16.to_le_bytes());
        truncated.extend_from_slice(&[0u8; 10]);
        let mut buf = truncated;
        buf.extend_from_slice(&good);
        let result = myox_scan_frames(&buf);
        assert_eq!(result.invalid_frames, 1);
        assert_eq!(result.frames.len(), 1);
        assert_eq!(result.frames[0].seq, 1);
    }

    #[test]
    fn scan_skips_garbage_before_sync() {
        let payload = vec![0u8; 4];
        let frame = build_frame(MYOX_TYPE_EMG_RAW, 0, 0, &payload);
        let mut buf = vec![0xDE, 0xAD, 0xBE, 0xEF];
        buf.extend_from_slice(&frame);
        let result = myox_scan_frames(&buf);
        assert_eq!(result.resync_bytes, 4);
        assert_eq!(result.frames.len(), 1);
    }

    #[test]
    fn scan_extracts_several_frames_in_one_buffer() {
        let mut buf = build_frame(MYOX_TYPE_EMG_RAW, 0, 0, &[0u8; 4]);
        buf.extend_from_slice(&build_frame(MYOX_TYPE_IMU_GYRO, 5, 50, &i16_payload(&[1, 2, 3])));
        let result = myox_scan_frames(&buf);
        assert_eq!(result.frames.len(), 2);
        assert_eq!(result.frames[0].frame_type, MYOX_TYPE_EMG_RAW);
        assert_eq!(result.frames[1].frame_type, MYOX_TYPE_IMU_GYRO);
        assert_eq!(result.invalid_frames, 0);
    }

    #[test]
    fn seq_tracker_classifies_progression() {
        let mut tracker = MyoxSeqTracker::default();
        assert_eq!(tracker.observe(MYOX_TYPE_EMG_RAW, 0), MyoxSeqVerdict::First);
        assert_eq!(tracker.observe(MYOX_TYPE_EMG_RAW, 1), MyoxSeqVerdict::Fresh);
        assert_eq!(tracker.observe(MYOX_TYPE_EMG_RAW, 1), MyoxSeqVerdict::Duplicate);
        // 1 → 4 : les seq 2 et 3 ont été perdus.
        assert_eq!(tracker.observe(MYOX_TYPE_EMG_RAW, 4), MyoxSeqVerdict::Gap { missing_frames: 2 });
        // Suivi indépendant par type de trame (§4.1).
        assert_eq!(tracker.observe(MYOX_TYPE_IMU_ACC, 0), MyoxSeqVerdict::First);
    }

    #[test]
    fn seq_tracker_handles_u32_wraparound() {
        let mut tracker = MyoxSeqTracker::default();
        tracker.observe(MYOX_TYPE_EMG_RAW, u32::MAX - 1);
        // 0xFFFFFFFE → 0 : distance avant 2 → 1 trame perdue.
        assert_eq!(tracker.observe(MYOX_TYPE_EMG_RAW, 0), MyoxSeqVerdict::Gap { missing_frames: 1 });
    }

    #[test]
    fn seq_tracker_rebases_on_large_backward_jump() {
        let mut tracker = MyoxSeqTracker::default();
        tracker.observe(MYOX_TYPE_EMG_RAW, 1000);
        // Grand saut arrière (remise sous tension ?) : référence ré-établie,
        // pas compté comme perte (§4.1 « débordement géré »).
        assert_eq!(tracker.observe(MYOX_TYPE_EMG_RAW, 10), MyoxSeqVerdict::Rebase);
        assert_eq!(tracker.observe(MYOX_TYPE_EMG_RAW, 11), MyoxSeqVerdict::Fresh);
    }

    #[test]
    fn clock_tracker_detects_wraparound() {
        let mut clock = MyoxClockTracker::default();
        assert!(!clock.observe(1_000));
        assert!(!clock.observe(2_000));
        // Rebouclage u32 µs (≈ 71,6 min — §4.3).
        assert!(clock.observe(50));
        assert_eq!(clock.wraps, 1);
        assert!(!clock.observe(60));
    }

    #[test]
    fn decode_emg_interleaved_channels() {
        // [ch0_s0, ch1_s0, ch0_s1, ch1_s1] avec une échelle de 2 µV/LSB.
        let payload = i16_payload(&[1, -2, 3, 4]);
        let (ch0, ch1, trailing) = myox_decode_emg(&payload, 2.0);
        assert_eq!(ch0, vec![2.0, 6.0]);
        assert_eq!(ch1, vec![-4.0, 8.0]);
        assert_eq!(trailing, 0);
        // Payload impair : les octets orphelins sont signalés (jamais jetés
        // silencieusement — l'appelant les compte).
        let (ch0, _, trailing) = myox_decode_emg(&[0u8; 6], 1.0);
        assert_eq!(ch0.len(), 1);
        assert_eq!(trailing, 2);
    }

    #[test]
    fn decode_imu_per_axis() {
        // 2 échantillons [ax, ay, az] — échelle acc 0,061 mg/LSB → g.
        let payload = i16_payload(&[1000, -1000, 2000, 0, 0, 0]);
        let (axes, trailing) = myox_decode_imu(&payload, [0.061; 3], true);
        assert_eq!(trailing, 0);
        assert_eq!(axes.len(), 3);
        assert!((axes[0][0] - 1000.0 * 0.061 / 1000.0).abs() < 1e-12);
        assert!((axes[1][0] + 1000.0 * 0.061 / 1000.0).abs() < 1e-12);
        // Gyro : dps directement (pas de conversion /1000).
        let (axes, _) = myox_decode_imu(&payload, [0.00875; 3], false);
        assert!((axes[2][0] - 2000.0 * 0.00875).abs() < 1e-12);
        // Octets orphelins signalés.
        let (_, trailing) = myox_decode_imu(&[0u8; 8], [1.0; 3], false);
        assert_eq!(trailing, 2);
    }

    #[test]
    fn decoder_end_to_end_emg_and_imu() {
        let mut decoder = MyoxStreamDecoder::new(default_myox_profile());
        // Trame EMG : 2 échantillons/canal (8 octets), échelle profil = 1 µV/LSB.
        let emg_payload = i16_payload(&[1, 2, 3, 4]);
        let frames = decoder.feed(&build_frame(MYOX_TYPE_EMG_RAW, 0, 1_000, &emg_payload));
        assert_eq!(frames.len(), 1);
        assert_eq!(frames[0].values.get("ch_01").unwrap(), &vec![1.0, 3.0]);
        assert_eq!(frames[0].values.get("ch_02").unwrap(), &vec![2.0, 4.0]);
        assert_eq!(frames[0].device_counter, Some(0));
        // Trame IMU acc : 1 échantillon × 3 axes, seq 7 (première du type).
        let acc_payload = i16_payload(&[1000, 0, 0]);
        let frames = decoder.feed(&build_frame(MYOX_TYPE_IMU_ACC, 7, 2_000, &acc_payload));
        assert_eq!(frames.len(), 1);
        assert_eq!(frames[0].values.get("imu_acc_x").unwrap().len(), 1);
        assert_eq!(frames[0].device_counter, Some(7));
        assert_eq!(decoder.frames_ok, 2);
        // Doublon EMG (seq 0 à nouveau) : ignoré et compté (§4.2).
        let frames = decoder.feed(&build_frame(MYOX_TYPE_EMG_RAW, 0, 3_000, &emg_payload));
        assert!(frames.is_empty());
        assert_eq!(decoder.duplicates, 1);
        // Trou de seq (0 → 2) : 1 trame perdue = 2 échantillons × 2 canaux.
        // La trame courante est valide — elle n'est pas jetée.
        let frames = decoder.feed(&build_frame(MYOX_TYPE_EMG_RAW, 2, 4_000, &emg_payload));
        assert_eq!(frames.len(), 1);
        assert_eq!(decoder.missing_frames, 1);
        assert_eq!(decoder.dropped_samples, 4);
        // Type inconnu : compté, pas une frame (§3).
        let frames = decoder.feed(&build_frame(0x77, 0, 5_000, &[0u8; 2]));
        assert!(frames.is_empty());
        assert_eq!(decoder.unknown_types, 1);
        // LOG_CHUNK / STATUS / EVENT : comptés (formats phase 2/4).
        decoder.feed(&build_frame(MYOX_TYPE_LOG_CHUNK, 0, 6_000, &[1, 2]));
        decoder.feed(&build_frame(MYOX_TYPE_STATUS, 0, 7_000, &[80]));
        decoder.feed(&build_frame(MYOX_TYPE_EVENT, 0, 8_000, &[1]));
        assert_eq!(
            (decoder.log_chunks, decoder.status_frames, decoder.event_frames),
            (1, 1, 1)
        );
        let summary = decoder.summary();
        assert!(summary.contains("doublons=1"));
        assert!(summary.contains("pertes_echantillons=4"));
    }

    #[test]
    fn decoder_counts_invalid_frames_without_losing_the_rest() {
        let mut decoder = MyoxStreamDecoder::new(default_myox_profile());
        let payload = vec![0u8; 4];
        let mut bad = build_frame(MYOX_TYPE_EMG_RAW, 0, 0, &payload);
        bad[3] ^= 0xFF; // seq corrompu → CRC invalide
        let frames = decoder.feed(&bad);
        assert!(frames.is_empty());
        assert_eq!(decoder.invalid_frames, 1);
        // La trame valide suivante est quand même décodée (resynchronisation).
        let good = build_frame(MYOX_TYPE_EMG_RAW, 0, 10, &payload);
        let frames = decoder.feed(&good);
        assert_eq!(frames.len(), 1);
        assert_eq!(decoder.frames_ok, 1);
    }

    #[test]
    fn decoder_counts_malformed_payloads() {
        let mut decoder = MyoxStreamDecoder::new(default_myox_profile());
        // Payload EMG de 6 octets : 1 paire complète + 2 octets orphelins.
        let frames = decoder.feed(&build_frame(MYOX_TYPE_EMG_RAW, 0, 0, &[0u8; 6]));
        assert_eq!(frames.len(), 1);
        assert_eq!(decoder.malformed_payloads, 1);
        assert_eq!(frames[0].values.get("ch_01").unwrap().len(), 1);
    }

    #[test]
    fn myox_channel_specs_cover_8_signals() {
        let adapter = EmgImuBleAdapter::with_identities(std::env::temp_dir().join("unused.json"));
        let channels = adapter.channel_specs();
        assert_eq!(channels.len(), 8);
        let emg: Vec<_> = channels.iter().filter(|c| c.data_type == DataType::EmgRaw).collect();
        assert_eq!(emg.len(), 2);
        assert!(emg.iter().all(|c| c.sample_rate == 2000.0 && c.units == "uV"));
        let acc: Vec<_> = channels.iter().filter(|c| c.data_type == DataType::ImuAccel).collect();
        assert_eq!(acc.len(), 3);
        assert!(acc.iter().all(|c| c.sample_rate == 500.0 && c.units == "g"));
        let gyro: Vec<_> = channels.iter().filter(|c| c.data_type == DataType::ImuGyro).collect();
        assert_eq!(gyro.len(), 3);
        assert!(gyro.iter().all(|c| c.sample_rate == 500.0 && c.units == "dps"));
    }
}
