//! Boucle d'envoi outbox → `POST /sessions/{id}/data/`.
//!
//! Fidèle au contrat P07 : write-before-send, reprise après crash, classement
//! des rejets (permanents vs transitoires), accusés de réception.
use std::collections::HashMap;
use std::io::Read;
use std::sync::Arc;


use crate::backend::{BackendClient, IngestReport};
use crate::error::BackendError;
use crate::outbox::{OutboxBlock, OutboxStore};

/// Raisons de rejet considérées comme permanentes (problème de contenu).
const PERMANENT_REASONS: [&str; 7] = [
    "checksum_mismatch",
    "invalid_content",
    "corrupt_block",
    "schema_violation",
    "unknown_session",
    "unknown_device",
    // Séance terminée (complétée ou annulée) : les blocs ne peuvent plus être
    // acceptés — rejet permanent honnête (P19).
    "not_recording",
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

/// L'uploader n'est pas `Clone` — il vit dans le `AgentCore`.
pub struct Uploader {
    pub client: Arc<BackendClient>,
    pub outbox: Arc<OutboxStore>,
    pub max_blocks: usize,
}

impl Uploader {
    pub fn new(client: Arc<BackendClient>, outbox: Arc<OutboxStore>) -> Self {
        Self {
            client,
            outbox,
            max_blocks: 50,
        }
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
            let max = self.max_blocks;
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

            match self.client.ingest_blocks(session_id, &wire_blocks).await {
                Ok(report) => {
                    self.apply_report(session_id, entries, &report, &mut result).await;
                    let _ = device_id;
                }
                Err(BackendError::AuthRequired(_)) => {
                    // Refresh puis reprise — un seul retry de reprise ici.
                    tracing::info!("uploader.auth_retried");
                    // Aucun réessai supplémentaire par passage : la prochaine
                    // passe gère la reprise (le refresh_once du client a déjà échoué).
                    result.transient_retries += 1;
                }
                Err(BackendError::RateLimited(_)) => {
                    result.transient_retries += 1;
                }
                Err(BackendError::Conflict(message))
                    if message.contains("not_recording")
                        || message.contains("unknown_session") =>
                {
                    // Séance terminée côté backend : rejet permanent des blocs de ce groupe.
                    let sid = session_id.to_string();
                    let seqs: Vec<i64> = entries.iter().map(|e| e.sequence_number).collect();
                    let outbox = self.outbox.clone();
                    let _ = tokio::task::spawn_blocking(move || {
                        for seq in seqs {
                            let _ = outbox.mark_rejected(Some(&sid), seq, "not_recording");
                        }
                    })
                    .await;
                    result.rejected_permanent += entries.len() as u32;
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
