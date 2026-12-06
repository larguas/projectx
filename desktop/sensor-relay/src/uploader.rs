//! Boucle d'envoi outbox → `POST /sessions/{id}/data/`.
//!
//! Fidèle au contrat P07 : write-before-send, reprise après crash, classement
//! des rejets (permanents vs transitoires), accusés de réception.
use std::collections::HashMap;
use std::io::Read;
use std::sync::Arc;
use std::sync::atomic::{AtomicUsize, Ordering};

use crate::backend::{BackendClient, IngestReport};
use crate::error::BackendError;
use crate::outbox::{OutboxBlock, OutboxStore};

/// Raisons de rejet considérées comme permanentes (problème de contenu).
const PERMANENT_REASONS: [&str; 8] = [
    "checksum_mismatch",
    "invalid_content",
    "corrupt_block",
    "schema_violation",
    "unknown_session",
    "unknown_device",
    // Séance terminée (complétée ou annulée) : les blocs ne peuvent plus être
    // acceptés — rejet permanent honnête (P19).
    "not_recording",
    // Même séquence, contenu différent : contrat « existing-first » du backend —
    // la copie locale ne peut jamais être acceptée, réessayer est inutile.
    "conflict",
];

fn is_permanent_rejection(reason: &str, kind: Option<&str>) -> bool {
    if kind == Some("transient") {
        return false;
    }
    if kind == Some("permanent") {
        return true;
    }
    PERMANENT_REASONS.contains(&reason)
        || reason.starts_with("content_")
        || reason.starts_with("invalid_")
}

/// Décompresse un bloc outbox (gzip de `{"...": ...}`) en JSON pour l'envoi.
fn decompress(payload: &[u8]) -> Option<serde_json::Value> {
    let mut decoder = flate2::read::GzDecoder::new(payload);
    let mut text = String::new();
    decoder.read_to_string(&mut text).ok()?;
    serde_json::from_str(&text).ok()
}

/// Résultat d'un passage de la boucle d'envoi.
#[derive(Debug, Clone, Default)]
pub struct UploadResult {
    pub sent: u32,
    pub acked: u32,
    pub duplicates: u32,
    pub rejected_permanent: u32,
    pub transient_retries: u32,
}

/// Borne par défaut du nombre de blocs par requête. Doit rester ≤ à
/// `INGEST_MAX_BLOCKS_PER_REQUEST` du backend (20 aujourd'hui) : au-delà, le
/// backend répond `400 too_many_blocks` et rien n'est jamais acquitté.
/// La vraie borne est synchronisée depuis `/protocol/`
/// (`max_blocks_per_request`) au démarrage — P07 : « limites issues de
/// `/protocol/` ».
const DEFAULT_MAX_BLOCKS: usize = 20;

/// L'uploader n'est pas `Clone` — il vit dans le `AgentCore`.
pub struct Uploader {
    pub client: Arc<BackendClient>,
    pub outbox: Arc<OutboxStore>,
    pub max_blocks: AtomicUsize,
}

impl Uploader {
    pub fn new(client: Arc<BackendClient>, outbox: Arc<OutboxStore>) -> Self {
        Self {
            client,
            outbox,
            max_blocks: AtomicUsize::new(DEFAULT_MAX_BLOCKS),
        }
    }

    /// Aligné sur la borne backend (`/protocol/` → `max_blocks_per_request`).
    /// Clampé ≥ 1 : un lot vide ne s'envoie jamais.
    pub fn set_max_blocks(&self, n: usize) {
        self.max_blocks.store(n.max(1), Ordering::SeqCst);
    }

    /// Un passage complet sur la séance : réclame et envoie tous les lots.
    pub async fn pump_session(&self, session_id: &str) -> UploadResult {
        let mut result = UploadResult::default();
        // Séance sans Device exploitable (aucun bloc avec Device rattaché) :
        // rien n'est envoyé — les blocs restent intacts dans le spool local.
        let uploadable = tokio::task::spawn_blocking({
            let outbox = self.outbox.clone();
            let sid = session_id.to_string();
            move || outbox.has_uploadable_blocks(&sid)
        })
        .await;
        match uploadable {
            Ok(Ok(false)) => {
                tracing::debug!(session_id = %session_id, "uploader.skip_empty_session");
                return result;
            }
            Ok(Err(e)) => {
                tracing::warn!(error = %e, "uploader.has_uploadable_blocks");
                return result;
            }
            Err(e) => {
                tracing::warn!(error = %e, "uploader.has_uploadable_blocks");
                return result;
            }
            _ => {}
        }
        // Réessais transitoires du passage précédent + reprise après crash.
        if let Err(e) = tokio::task::spawn_blocking({
            let outbox = self.outbox.clone();
            let sid = session_id.to_string();
            move || outbox.release_inflight(Some(&sid))
        })
        .await
        {
            tracing::warn!(error = %e, "uploader.release_inflight");
            return result;
        }

        let claimed = match tokio::task::spawn_blocking({
            let outbox = self.outbox.clone();
            let sid = session_id.to_string();
            let max = self.max_blocks.load(Ordering::SeqCst);
            move || outbox.claim_batch(&sid, max, None)
        })
        .await
        {
            Ok(Ok(claims)) => claims,
            Ok(Err(e)) => {
                tracing::warn!(error = %e, "uploader.claim");
                return result;
            }
            Err(e) => {
                tracing::warn!(error = %e, "uploader.claim");
                return result;
            }
        };

        if claimed.is_empty() {
            return result;
        }

        // Regrouper par (device_id, data_type).
        let mut groups: HashMap<(String, String), Vec<OutboxBlock>> = HashMap::new();
        for entry in claimed {
            groups
                .entry((entry.device_id.clone(), entry.data_type.clone()))
                .or_default()
                .push(entry);
        }

        for ((device_id, _data_type), entries) in groups {
            // Construire le corps JSON : un tableau de blocs wire.
            let mut wire_blocks: Vec<serde_json::Value> = Vec::new();
            for entry in &entries {
                if let Some(wire) = decompress(&entry.payload) {
                    // Mettre à jour client_sent_at à chaque tentative.
                    let wire_ts = chrono::Utc::now().to_rfc3339_opts(chrono::SecondsFormat::Millis, true);
                    let mut wire = wire;
                    if let Some(obj) = wire.as_object_mut() {
                        obj.insert("client_sent_at".to_string(), serde_json::Value::String(wire_ts));
                    }
                    wire_blocks.push(wire);
                }
            }
            if wire_blocks.is_empty() {
                continue;
            }

            // `ingest_blocks_refresh` : sur 401, refresh unique du jeton puis
            // reprise (contrat P07 « 401 avec refresh »). Sans lui, le jeton
            // d'accès (5 min) expiré fige l'envoi en 401 jusqu'à un refresh
            // déclenché ailleurs.
            match self.client.ingest_blocks_refresh(session_id, &wire_blocks).await {
                Ok(report) => {
                    self.apply_report(session_id, entries, &report, &mut result).await;
                    let _ = device_id;
                }
                Err(BackendError::AuthRequired(_)) => {
                    // Le refresh a déjà échoué (paire invalide/expirée) : réauth
                    // utilisateur nécessaire. Aucun réessai par passage.
                    tracing::info!("uploader.auth_retried");
                    result.transient_retries += 1;
                }
                Err(BackendError::RateLimited(_)) => {
                    result.transient_retries += 1;
                }
                Err(BackendError::Conflict(message))
                    if message.contains("not_recording")
                        || message.contains("unknown_session") =>
                {
                    // Séance terminée côté backend : rejet permanent des blocs de
                    // ce groupe (marqués `rejected`, conservés pour diagnostic).
                    self.reject_group(session_id, &entries, "not_recording", &mut result)
                        .await;
                }
                Err(BackendError::NotFound(message))
                    if message.contains("not_found") || message.contains("unknown") =>
                {
                    // Séance introuvable côté backend : aucune reprise possible.
                    self.reject_group(session_id, &entries, "unknown_session", &mut result)
                        .await;
                }
                Err(BackendError::Incompatible(_)) | Err(BackendError::Unreachable(_)) => {
                    result.transient_retries += 1;
                }
                Err(e) => {
                    tracing::warn!(error = %e, "uploader.envoi_echoue");
                    result.transient_retries += 1;
                }
            }
        }

        tracing::info!(
            session_id = %session_id,
            envoyes = result.sent,
            acquittes = result.acked,
            doublons = result.duplicates,
            rejetes = result.rejected_permanent,
            reessais = result.transient_retries,
            "uploader.passage"
        );
        result
    }

    /// Rejet permanent d'un groupe : marque chaque bloc `rejected` dans l'outbox
    /// (conservés pour diagnostic, jamais supprimés ici) et compte le rejet.
    async fn reject_group(
        &self,
        session_id: &str,
        entries: &[OutboxBlock],
        reason: &str,
        result: &mut UploadResult,
    ) {
        let sid = session_id.to_string();
        let seqs: Vec<i64> = entries.iter().map(|e| e.sequence_number).collect();
        let reason = reason.to_string();
        let outbox = self.outbox.clone();
        let _ = tokio::task::spawn_blocking(move || {
            for seq in seqs {
                let _ = outbox.mark_rejected(Some(&sid), seq, &reason);
            }
        })
        .await;
        result.rejected_permanent += entries.len() as u32;
    }

    async fn apply_report(
        &self,
        session_id: &str,
        sent: Vec<OutboxBlock>,
        report: &IngestReport,
        result: &mut UploadResult,
    ) {
        let sent_seqs: Vec<i64> = sent.iter().map(|e| e.sequence_number).collect();
        let mut acked: Vec<i64> = Vec::new();
        let mut duplicates: Vec<i64> = Vec::new();

        for &seq in &report.received {
            if sent_seqs.contains(&seq) {
                acked.push(seq);
            }
        }
        for &seq in &report.duplicates {
            if sent_seqs.contains(&seq) {
                duplicates.push(seq);
            }
        }

        // Marquer ackés (les doublons sont aussi considérés comme acquis).
        let all_acked: Vec<i64> = acked.iter().chain(duplicates.iter()).copied().collect();
        if !all_acked.is_empty() {
            let sid = session_id.to_string();
            let seqs = all_acked.clone();
            let outbox = self.outbox.clone();
            let _ = tokio::task::spawn_blocking(move || outbox.mark_acked(Some(&sid), &seqs)).await;
            result.acked += acked.len() as u32;
            result.duplicates += duplicates.len() as u32;
            result.sent += sent_seqs.len() as u32;
        }

        // Marquer rejetés (permanents).
        let sent_by_seq: HashMap<i64, &OutboxBlock> =
            sent.iter().map(|e| (e.sequence_number, e)).collect();
        for rejected in &report.rejected {
            let seq = rejected
                .get("seq")
                .or_else(|| rejected.get("sequence_number"))
                .or_else(|| rejected.get("sequence"))
                .and_then(|v| {
                    v.as_i64().or_else(|| v.as_str().and_then(|s| s.parse::<i64>().ok()))
                });
            let Some(seq) = seq else { continue };
            let Some(claimed) = sent_by_seq.get(&seq) else { continue };
            let reason = rejected
                .get("reason")
                .or_else(|| rejected.get("code"))
                .and_then(|v| v.as_str())
                .unwrap_or("unknown")
                .to_string();
            let kind = rejected.get("kind").and_then(|v| v.as_str()).map(|s| s.to_string());
            let permanent = is_permanent_rejection(&reason, kind.as_deref())
                || claimed.attempts >= 10;
            if permanent {
                let sid = session_id.to_string();
                let outbox = self.outbox.clone();
                let reason_c = reason.clone();
                let _ = tokio::task::spawn_blocking(move || outbox.mark_rejected(Some(&sid), seq, &reason_c)).await;
                result.rejected_permanent += 1;
            } else {
                // Transitoire : on laisse le bloc inflight — la prochaine passe le réessaiera.
                result.transient_retries += 1;
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::auth::{AuthSession, TokenStore};
    use axum::extract::State;
    use axum::http::StatusCode;
    use axum::response::IntoResponse;
    use axum::routing::post;
    use axum::{Json, Router};
    use std::io::Write;
    use std::sync::Mutex;

    // -- faux backend (contrat feature 07) ------------------------------------

    #[derive(Clone)]
    struct FakeState {
        mode: &'static str,
        max_seen: Arc<AtomicUsize>,
    }

    /// Mime le backend réel : gzip + JSON, borne `INGEST_MAX_BLOCKS_PER_REQUEST`
    /// = 20 (`400 too_many_blocks` au-delà), et mode `not_recording` (409).
    async fn ingest_handler(
        State(state): State<FakeState>,
        body: axum::body::Bytes,
    ) -> axum::response::Response {
        let mut decoder = flate2::read::GzDecoder::new(&body[..]);
        let mut text = String::new();
        let _ = decoder.read_to_string(&mut text);
        let blocks: Vec<serde_json::Value> = serde_json::from_str(&text).unwrap_or_default();
        state.max_seen.fetch_max(blocks.len(), Ordering::SeqCst);

        if blocks.len() > 20 {
            return (
                StatusCode::BAD_REQUEST,
                Json(serde_json::json!({
                    "error": {
                        "code": "too_many_blocks",
                        "message": format!("Maximum 20 blocs par requête (reçu : {}).", blocks.len()),
                        "details": {}
                    }
                })),
            )
                .into_response();
        }
        if state.mode == "not_recording" {
            return (
                StatusCode::CONFLICT,
                Json(serde_json::json!({
                    "error": {
                        "code": "not_recording",
                        "message": "La séance est au statut « completed » ; l'ingestion exige le statut « recording » (démarrage via POST /sessions/{id}/start/).",
                        "details": {}
                    }
                })),
            )
                .into_response();
        }
        let received: Vec<i64> = blocks
            .iter()
            .filter_map(|b| b["sequence_number"].as_i64())
            .collect();
        // Conflit de contenu : le backend réel ingère les blocs valides puis
        // renvoie 409 AVEC le rapport complet en corps (services.py).
        if state.mode == "conflict_report" && received.len() >= 2 {
            let conflicting = received[1];
            let report = serde_json::json!({
                "received": received.iter().copied().filter(|s| *s != conflicting).collect::<Vec<i64>>(),
                "duplicates": [],
                "rejected": [{ "seq": conflicting, "reason": "conflict", "kind": "permanent" }],
                "next_expected": {},
                "warnings": []
            });
            return (StatusCode::CONFLICT, Json(report)).into_response();
        }
        (
            StatusCode::OK,
            Json(serde_json::json!({
                "received": received,
                "duplicates": [],
                "rejected": [],
                "next_expected": {},
                "warnings": []
            })),
        )
            .into_response()
    }

    async fn spawn_fake_backend(mode: &'static str, max_seen: Arc<AtomicUsize>) -> String {
        let app = Router::new()
            .route("/api/v1/sessions/{sid}/data/", post(ingest_handler))
            .with_state(FakeState { mode, max_seen });
        let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let addr = listener.local_addr().unwrap();
        tokio::spawn(async move {
            axum::serve(listener, app).await.unwrap();
        });
        format!("http://{addr}")
    }

    // -- helpers ---------------------------------------------------------------

    fn test_client(base: &str) -> Arc<BackendClient> {
        // `insecure_file = true` : pas de trousseau OS en test. Le faux backend
        // ignore l'en-tête Authorization, la paire absente ne gêne pas.
        let store = TokenStore::new(base, true);
        let auth = Arc::new(Mutex::new(AuthSession::new(store)));
        Arc::new(BackendClient::new(base, auth))
    }

    fn test_outbox() -> (Arc<OutboxStore>, std::path::PathBuf) {
        let dir = std::env::temp_dir()
            .join(format!("sensor-relay-test-uploader-{}", uuid::Uuid::new_v4()));
        std::fs::create_dir_all(&dir).unwrap();
        let path = dir.join("outbox.db");
        (Arc::new(OutboxStore::new(path.clone(), 64)), dir)
    }

    /// Bloc wire gzipé comme le pipeline le stocke dans l'outbox.
    fn gzip_wire_block(seq: i64) -> Vec<u8> {
        let wire = serde_json::json!({
            "protocol_version": "1.0",
            "session_id": "sess-1",
            "device_id": "dev-1",
            "sequence_number": seq,
            "acquisition_timestamp": "2026-12-06T12:00:00.000Z",
            "client_sent_at": "2026-12-06T12:00:01.000Z",
            "sample_rate": 250.0,
            "data_type": "emg_raw",
            "channels": [{"channel_id": "ch_01", "units": "mV", "samples": [0.1, 0.2]}],
        });
        let mut enc = flate2::write::GzEncoder::new(Vec::new(), flate2::Compression::default());
        enc.write_all(serde_json::to_string(&wire).unwrap().as_bytes())
            .unwrap();
        enc.finish().unwrap()
    }

    // -- classifications ---------------------------------------------------------

    #[test]
    fn rejection_classifications() {
        assert!(is_permanent_rejection("not_recording", None));
        assert!(is_permanent_rejection("unknown_session", None));
        assert!(is_permanent_rejection("checksum_mismatch", None));
        assert!(is_permanent_rejection("content_differs", None)); // préfixe content_
        // Problème client → transitoire (et non contents) : un rejet de lot
        // trop gros doit disparaître une fois la borne synchronisée, pas polluer
        // le spool en « rejected ».
        assert!(!is_permanent_rejection("too_many_blocks", None));
        assert!(!is_permanent_rejection("whatever", Some("transient")));
        assert!(is_permanent_rejection("whatever", Some("permanent")));
        // Conflit de contenu (409 `conflict`) : permanent (existing-first).
        assert!(is_permanent_rejection("conflict", None));
    }

    #[test]
    fn default_batch_size_is_backend_safe() {
        let (outbox, dir) = test_outbox();
        let up = Uploader::new(test_client("http://127.0.0.1:9"), outbox);
        // Le backend réel refuse > 20 blocs/requête (`INGEST_MAX_BLOCKS_PER_REQUEST`) :
        // le défaut ne doit pas la dépasser, sinon chaque requête pleine est un
        // 400 `too_many_blocks` et plus aucun bloc n'est jamais acquitté.
        assert_eq!(up.max_blocks.load(Ordering::SeqCst), 20);
        up.set_max_blocks(0);
        assert_eq!(up.max_blocks.load(Ordering::SeqCst), 1); // clampé ≥ 1
        up.set_max_blocks(15);
        assert_eq!(up.max_blocks.load(Ordering::SeqCst), 15);
        std::fs::remove_dir_all(dir).ok();
    }

    // -- intégration : faux backend ----------------------------------------------

    #[tokio::test]
    async fn pump_acks_within_backend_batch_limit() {
        let max_seen = Arc::new(AtomicUsize::new(0));
        let base = spawn_fake_backend("ok", max_seen.clone()).await;
        let (outbox, dir) = test_outbox();
        for seq in 0..25i64 {
            outbox
                .enqueue("sess-1", "dev-1", "emg_raw", seq, &gzip_wire_block(seq), 2)
                .unwrap();
        }
        let up = Uploader::new(test_client(&base), outbox.clone());
        // Simule la synchro `/protocol/` au démarrage (max_blocks_per_request = 20).
        up.set_max_blocks(20);

        let r1 = up.pump_session("sess-1").await;
        assert_eq!(r1.acked, 20, "{r1:?}");
        assert_eq!(r1.transient_retries, 0, "{r1:?}");

        let r2 = up.pump_session("sess-1").await;
        assert_eq!(r2.acked, 5, "{r2:?}");
        assert_eq!(r2.transient_retries, 0, "{r2:?}");

        // Jamais au-delà de la borne backend : plus de 400 `too_many_blocks`,
        // donc plus de boucle de réessai infini (le figement de l'envoi).
        assert_eq!(max_seen.load(Ordering::SeqCst), 20);
        let stats = outbox.pending_stats(Some("sess-1")).unwrap();
        assert_eq!(stats.pending_blocks, 0);
        assert_eq!(stats.acked_blocks, 25);
        std::fs::remove_dir_all(dir).ok();
    }

    #[tokio::test]
    async fn pump_marks_not_recording_as_permanent() {
        let max_seen = Arc::new(AtomicUsize::new(0));
        let base = spawn_fake_backend("not_recording", max_seen.clone()).await;
        let (outbox, dir) = test_outbox();
        for seq in 0..3i64 {
            outbox
                .enqueue("sess-1", "dev-1", "emg_raw", seq, &gzip_wire_block(seq), 2)
                .unwrap();
        }
        let up = Uploader::new(test_client(&base), outbox.clone());

        let r = up.pump_session("sess-1").await;
        // Avant correctif : `error.code` lu au mauvais endroit → message sans
        // préfixe → branche `not_recording` jamais déclenchée → « transitoire »
        // → réessai infini de blocs qui ne pourront jamais passer.
        assert_eq!(r.rejected_permanent, 3, "{r:?}");
        assert_eq!(r.transient_retries, 0, "{r:?}");
        let stats = outbox.pending_stats(Some("sess-1")).unwrap();
        assert_eq!(stats.pending_blocks, 0); // la boucle s'arrête
        assert_eq!(stats.rejected_blocks, 3); // conservés pour diagnostic
        std::fs::remove_dir_all(dir).ok();
    }

    #[tokio::test]
    async fn pump_applies_conflict_report_body() {
        let max_seen = Arc::new(AtomicUsize::new(0));
        let base = spawn_fake_backend("conflict_report", max_seen.clone()).await;
        let (outbox, dir) = test_outbox();
        for seq in 0..3i64 {
            outbox
                .enqueue("sess-1", "dev-1", "emg_raw", seq, &gzip_wire_block(seq), 2)
                .unwrap();
        }
        let up = Uploader::new(test_client(&base), outbox.clone());

        let r = up.pump_session("sess-1").await;
        // Le backend réel répond 409 `conflict` AVEC le rapport complet : les
        // blocs valides du lot sont ingérés, seul le bloc en conflit est refusé
        // (permanent — contrat « existing-first »). Avant correctif : le 409
        // passait pour transitoire → tout le lot (y compris les blocs valides
        // déjà ingérés) était réessayé → gel de tête de file.
        assert_eq!(r.acked, 2, "{r:?}");
        assert_eq!(r.rejected_permanent, 1, "{r:?}");
        assert_eq!(r.transient_retries, 0, "{r:?}");
        let stats = outbox.pending_stats(Some("sess-1")).unwrap();
        assert_eq!(stats.pending_blocks, 0);
        assert_eq!(stats.acked_blocks, 2);
        assert_eq!(stats.rejected_blocks, 1);
        std::fs::remove_dir_all(dir).ok();
    }
}
