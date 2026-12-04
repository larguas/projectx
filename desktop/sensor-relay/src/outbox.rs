//! Outbox SQLite : persistance des blocs avant envoi (write-before-send),
//! compteurs de séquence, annotations.
//!
//! Toutes les opérations SQLite sont synchrones ; l'API `async_*` les délègue
//! via `tokio::task::spawn_blocking` pour ne pas bloquer la boucle.
use std::path::{Path, PathBuf};

use chrono::Utc;
use rusqlite::{params, Connection};

use crate::types::PendingStats;

const SCHEMA_VERSION: i32 = 1;

pub struct OutboxStore {
    path: PathBuf,
    spool_max_mb: u64,
}

#[derive(Debug, Clone)]
pub enum OutboxError {
    Full(String),
    Backend(String),
}

impl std::fmt::Display for OutboxError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            OutboxError::Full(m) => write!(f, "{m}"),
            OutboxError::Backend(m) => write!(f, "{m}"),
        }
    }
}

impl std::error::Error for OutboxError {}

/// Une ligne outbox (avant envoi).
#[derive(Debug, Clone)]
pub struct OutboxBlock {
    pub id: i64,
    pub session_id: String,
    pub device_id: String,
    pub data_type: String,
    pub sequence_number: i64,
    pub payload: Vec<u8>,
    pub n_samples: i64,
    pub attempts: i64,
}

fn now_iso() -> String {
    Utc::now().to_rfc3339_opts(chrono::SecondsFormat::Millis, true)
}

impl OutboxStore {
    pub fn new(path: PathBuf, spool_max_mb: u64) -> Self {
        Self { path, spool_max_mb }
    }

    fn ensure_dirs(&self) -> std::io::Result<()> {
        if let Some(parent) = self.path.parent() {
            std::fs::create_dir_all(parent)?;
        }
        Ok(())
    }

    fn connect(&self) -> Result<Connection, String> {
        self.ensure_dirs().map_err(|e| e.to_string())?;
        let conn = Connection::open(&self.path).map_err(|e| e.to_string())?;
        conn.execute_batch(
            "PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000;",
        )
        .map_err(|e| e.to_string())?;
        let version: i32 = conn
            .query_row("PRAGMA user_version", [], |r| r.get(0))
            .map_err(|e| e.to_string())?;
        if version > SCHEMA_VERSION {
            return Err(format!(
                "Schéma outbox plus récent ({version}) que supporté ({SCHEMA_VERSION})"
            ));
        }
        if version < 1 {
            self.migrate_v1(&conn)?;
            conn.execute_batch("PRAGMA user_version=1;")
                .map_err(|e| e.to_string())?;
        }
        self.reconcile_acked_counters(&conn)?;
        Ok(conn)
    }

    fn migrate_v1(&self, conn: &Connection) -> Result<(), String> {
        conn.execute_batch(
            "BEGIN;
             CREATE TABLE IF NOT EXISTS local_sessions (
                 local_id TEXT PRIMARY KEY,
                 server_id TEXT,
                 athlete_id TEXT,
                 state TEXT,
                 created_at TEXT NOT NULL,
                 updated_at TEXT NOT NULL
             );
             CREATE TABLE IF NOT EXISTS sequence_counters (
                 session_id TEXT NOT NULL,
                 device_id TEXT NOT NULL,
                 data_type TEXT NOT NULL,
                 next_sequence INTEGER NOT NULL,
                 PRIMARY KEY (session_id, device_id, data_type)
             );
             CREATE TABLE IF NOT EXISTS outbox (
                 id INTEGER PRIMARY KEY AUTOINCREMENT,
                 session_id TEXT NOT NULL,
                 device_id TEXT NOT NULL,
                 data_type TEXT NOT NULL,
                 sequence_number INTEGER NOT NULL,
                 payload BLOB NOT NULL,
                 n_samples INTEGER NOT NULL,
                 status TEXT NOT NULL DEFAULT 'pending',
                 attempts INTEGER NOT NULL DEFAULT 0,
                 last_error TEXT,
                 created_at TEXT NOT NULL,
                 updated_at TEXT NOT NULL,
                 UNIQUE (session_id, device_id, data_type, sequence_number)
             );
             CREATE INDEX IF NOT EXISTS idx_outbox_status_session_seq
                 ON outbox (status, session_id, sequence_number);
             CREATE INDEX IF NOT EXISTS idx_outbox_session_status
                 ON outbox (session_id, status);
             CREATE TABLE IF NOT EXISTS annotations_outbox (
                 id INTEGER PRIMARY KEY AUTOINCREMENT,
                 session_id TEXT NOT NULL,
                 payload BLOB NOT NULL,
                 status TEXT NOT NULL DEFAULT 'pending',
                 attempts INTEGER NOT NULL DEFAULT 0,
                 last_error TEXT,
                 created_at TEXT NOT NULL,
                 updated_at TEXT NOT NULL
             );
             CREATE TABLE IF NOT EXISTS kv (
                 key TEXT PRIMARY KEY,
                 value TEXT
             );
             COMMIT;",
        )
        .map_err(|e| e.to_string())?;
        Ok(())
    }

    fn reconcile_acked_counters(&self, conn: &Connection) -> Result<(), String> {
        conn.execute_batch("DELETE FROM kv WHERE key LIKE 'acked_count:%';")
            .map_err(|e| e.to_string())?;
        conn.execute_batch(
            "INSERT INTO kv (key, value)
             SELECT 'acked_count:' || session_id, CAST(COUNT(*) AS TEXT)
             FROM outbox WHERE status='acked' GROUP BY session_id;",
        )
        .map_err(|e| e.to_string())?;
        Ok(())
    }

    fn size_bytes_unlocked(&self, conn: &Connection) -> Result<u64, String> {
        let row: (u64,) = conn
            .query_row(
                "SELECT COALESCE(SUM(LENGTH(payload)),0) FROM outbox WHERE status != 'acked'",
                [],
                |r| Ok((r.get(0)?,)),
            )
            .map_err(|e| e.to_string())?;
        Ok(row.0)
    }

    fn bump_acked_counter(&self, conn: &Connection, session_id: &str, delta: i64) -> Result<(), String> {
        let key = format!("acked_count:{session_id}");
        if delta > 0 {
            conn.execute(
                "INSERT INTO kv (key, value) VALUES (?, ?)
                 ON CONFLICT(key) DO UPDATE SET value = CAST(value AS INTEGER) + excluded.value",
                params![key, delta.to_string()],
            )
            .map_err(|e| e.to_string())?;
            return Ok(());
        }
        let val: Option<String> = conn
            .query_row("SELECT value FROM kv WHERE key=?", params![key], |r| r.get(0))
            .ok();
        let Some(old) = val else { return Ok(()) };
        let new = (old.parse::<i64>().unwrap_or(0) + delta).max(0);
        if new == 0 {
            conn.execute("DELETE FROM kv WHERE key=?", params![key]).map_err(|e| e.to_string())?;
        } else {
            conn.execute("UPDATE kv SET value=? WHERE key=?", params![new.to_string(), key])
                .map_err(|e| e.to_string())?;
        }
        Ok(())
    }

    fn acked_count_unlocked(&self, conn: &Connection, session_id: Option<&str>) -> Result<i64, String> {
        match session_id {
            Some(sid) => {
                let val: Option<String> = conn
                    .query_row("SELECT value FROM kv WHERE key=?", params![format!("acked_count:{sid}")], |r| r.get(0))
                    .ok();
                Ok(val.and_then(|v| v.parse().ok()).unwrap_or(0))
            }
            None => {
                let row: (i64,) = conn
                    .query_row(
                        "SELECT COALESCE(SUM(CAST(value AS INTEGER)), 0) FROM kv WHERE key LIKE 'acked_count:%'",
                        [],
                        |r| Ok((r.get(0)?,)),
                    )
                    .map_err(|e| e.to_string())?;
                Ok(row.0)
            }
        }
    }

    /// Dernier numéro délivré pour un flux, ou `None` si neuf.
    pub fn load_sequence(&self, session_id: &str, device_id: &str, data_type: &str) -> Result<Option<i64>, String> {
        let conn = self.connect()?;
        let row: Option<(i64,)> = conn
            .query_row(
                "SELECT next_sequence FROM sequence_counters WHERE session_id=? AND device_id=? AND data_type=?",
                params![session_id, device_id, data_type],
                |r| Ok((r.get(0)?,)),
            )
            .ok();
        if let Some((next,)) = row {
            if next <= 0 {
                return Ok(None);
            }
            return Ok(Some(next - 1));
        }
        // Compat : déduire depuis l'outbox.
        let row2: Option<i64> = conn
            .query_row(
                "SELECT MAX(sequence_number) FROM outbox WHERE session_id=? AND device_id=? AND data_type=?",
                params![session_id, device_id, data_type],
                |r| r.get(0),
            )
            .ok()
            .flatten();
        Ok(row2)
    }

    fn upsert_counter(&self, conn: &Connection, session_id: &str, device_id: &str, data_type: &str, delivered: i64) -> Result<(), String> {
        let next = delivered + 1;
        conn.execute(
            "INSERT INTO sequence_counters (session_id, device_id, data_type, next_sequence)
             VALUES (?, ?, ?, ?)
             ON CONFLICT(session_id, device_id, data_type)
             DO UPDATE SET next_sequence = MAX(sequence_counters.next_sequence, excluded.next_sequence)",
            params![session_id, device_id, data_type, next],
        )
        .map_err(|e| e.to_string())?;
        Ok(())
    }

    /// Vrai si la séance contient au moins un bloc à envoyer au backend
    /// (device_id non vide). Une séance de modèle temporaire (P08) produit des
    /// blocs avec ``device_id`` vide : ils restent dans le spool local et ne
    /// sont jamais envoyés — le backend exige un ``device_id`` UUID rattaché
    /// à la séance.
    pub fn has_uploadable_blocks(&self, session_id: &str) -> Result<bool, String> {
        let conn = self.connect()?;
        let n: i64 = conn
            .query_row(
                "SELECT COUNT(*) FROM outbox WHERE session_id=? AND device_id != '' AND status IN ('pending','inflight')",
                params![session_id],
                |r| r.get(0),
            )
            .unwrap_or(0);
        Ok(n > 0)
    }

    /// Persiste un bloc (gzip JSON). Idempotent : un bloc déjà présent n'est pas recréé.
    pub fn enqueue(
        &self,
        session_id: &str,
        device_id: &str,
        data_type: &str,
        sequence_number: i64,
        payload_gz: &[u8],
        n_samples: i64,
    ) -> Result<i64, OutboxError> {
        let conn = self.connect().map_err(OutboxError::Backend)?;
        let now = now_iso();
        // Vérifier le quota avant insertion (refus sans perte).
        if self.spool_max_mb > 0 {
            let current = self.size_bytes_unlocked(&conn).map_err(OutboxError::Backend)?;
            let limit = self.spool_max_mb.saturating_mul(1024 * 1024);
            if current + payload_gz.len() as u64 > limit {
                return Err(OutboxError::Full(format!(
                    "Spool plein ({} > {} octets) : impossible d'enregistrer le bloc sans perte",
                    current + payload_gz.len() as u64,
                    limit
                )));
            }
        }

        let result = (|| -> Result<i64, String> {
            let tx = conn.unchecked_transaction().map_err(|e| e.to_string())?;
            tx.execute(
                "INSERT INTO outbox (session_id, device_id, data_type, sequence_number, payload, n_samples, status, attempts, last_error, created_at, updated_at)
                 VALUES (?, ?, ?, ?, ?, ?, 'pending', 0, NULL, ?, ?)",
                params![session_id, device_id, data_type, sequence_number, payload_gz.to_vec(), n_samples, now, now],
            )
            .map_err(|e| e.to_string())?;
            let rowid = tx.last_insert_rowid();
            self.upsert_counter(&tx, session_id, device_id, data_type, sequence_number)?;
            tx.commit().map_err(|e| e.to_string())?;
            Ok(rowid)
        })();

        match result {
            Ok(id) => {
                let _ = self.ensure_dirs();
                Ok(id)
            }
            Err(e) => {
                // Idempotence locale : bloc déjà présent → retourner son id.
                let conn2 = self.connect().map_err(OutboxError::Backend)?;
                let existing: Option<i64> = conn2
                    .query_row(
                        "SELECT id FROM outbox WHERE session_id=? AND device_id=? AND data_type=? AND sequence_number=?",
                        params![session_id, device_id, data_type, sequence_number],
                        |r| r.get(0),
                    )
                    .ok();
                match existing {
                    Some(id) => Ok(id),
                    None => Err(OutboxError::Backend(e)),
                }
            }
        }
    }

    /// Prend les blocs pending (→ inflight) jusqu'aux bornes.
    pub fn claim_batch(
        &self,
        session_id: &str,
        max_blocks: usize,
        max_bytes: Option<usize>,
    ) -> Result<Vec<OutboxBlock>, String> {
        let conn = self.connect()?;
        let mut total_bytes = 0usize;
        let rows = {
            let tx = conn.unchecked_transaction().map_err(|e| e.to_string())?;
            let selected = {
                let mut stmt = tx
                    .prepare(
                        "SELECT id, session_id, device_id, data_type, sequence_number, payload, n_samples, attempts
                         FROM outbox WHERE session_id=? AND status='pending'
                         ORDER BY sequence_number ASC, id ASC",
                    )
                    .map_err(|e| e.to_string())?;
                let mut iter = stmt
                    .query_map(params![session_id], |row| {
                        Ok((
                            row.get::<_, i64>(0)?,
                            row.get::<_, String>(1)?,
                            row.get::<_, String>(2)?,
                            row.get::<_, String>(3)?,
                            row.get::<_, i64>(4)?,
                            row.get::<_, Vec<u8>>(5)?,
                            row.get::<_, i64>(6)?,
                            row.get::<_, i64>(7)?,
                        ))
                    })
                    .map_err(|e| e.to_string())?;
                let mut selected = Vec::new();
                while let Some(row) = iter.next() {
                    let (id, sess, dev, dt, seq, payload, n_samples, attempts) = row.map_err(|e| e.to_string())?;
                    if selected.len() >= max_blocks {
                        break;
                    }
                    let size = payload.len();
                    if let Some(limit) = max_bytes {
                        if !selected.is_empty() && total_bytes + size > limit {
                            break;
                        }
                    }
                    total_bytes += size;
                    selected.push(OutboxBlock {
                        id,
                        session_id: sess,
                        device_id: dev,
                        data_type: dt,
                        sequence_number: seq,
                        payload,
                        n_samples,
                        attempts,
                    });
                }
                selected
            };
            let mut ids: Vec<i64> = Vec::new();
            for b in &selected {
                ids.push(b.id);
            }
            if !ids.is_empty() {
                let now = now_iso();
                for id in &ids {
                    tx.execute(
                        "UPDATE outbox SET status='inflight', attempts=attempts+1, updated_at=? WHERE id=?",
                        params![now, id],
                    )
                    .map_err(|e| e.to_string())?;
                }
            }
            tx.commit().map_err(|e| e.to_string())?;
            selected
        };
        Ok(rows)
    }

    /// Marque comme ackés les séquences données (globalement : par numéro de
    /// séquence, par séance : par séance + séquences).
    pub fn mark_acked(&self, session_id: Option<&str>, seqs: &[i64]) -> Result<u32, String> {
        if seqs.is_empty() {
            return Ok(0);
        }
        let conn = self.connect()?;
        let now = now_iso();
        let tx = conn.unchecked_transaction().map_err(|e| e.to_string())?;
        let mut acked = 0u32;
        match session_id {
            Some(sid) => {
                let placeholders = seqs.iter().map(|_| "?").collect::<Vec<_>>().join(",");
                let sql = format!(
                    "UPDATE outbox SET status='acked', updated_at=? WHERE session_id=? AND sequence_number IN ({placeholders}) AND status IN ('inflight','pending')"
                );
                let mut args: Vec<rusqlite::types::Value> = vec![now.clone().into(), sid.to_string().into()];
                for s in seqs {
                    args.push((*s).into());
                }
                let params_ref: Vec<&dyn rusqlite::types::ToSql> = args.iter().map(|v| v as _).collect();
                let n = tx.execute(&sql, params_ref.as_slice()).map_err(|e| e.to_string())?;
                acked += n as u32;
                if n > 0 {
                    self.bump_acked_counter(&tx, sid, n as i64)?;
                }
            }
            None => {
                // Globalement : regrouper par séance.
                let mut sessions = Vec::new();
                let mut seen: std::collections::HashSet<String> = std::collections::HashSet::new();
                let mut stmt = tx
                    .prepare("SELECT DISTINCT session_id FROM outbox WHERE status IN ('inflight','pending')")
                    .map_err(|e| e.to_string())?;
                let mut iter = stmt.query_map([], |row| row.get::<_, String>(0)).map_err(|e| e.to_string())?;
                while let Some(row) = iter.next() {
                    let sid = row.map_err(|e| e.to_string())?;
                    if seen.insert(sid.clone()) {
                        sessions.push(sid);
                    }
                }
                for sid in sessions {
                    let placeholders = seqs.iter().map(|_| "?").collect::<Vec<_>>().join(",");
                    let sql = format!(
                        "UPDATE outbox SET status='acked', updated_at=? WHERE session_id=? AND sequence_number IN ({placeholders}) AND status IN ('inflight','pending')"
                    );
                    let mut args: Vec<rusqlite::types::Value> = vec![now.clone().into(), sid.clone().into()];
                    for s in seqs {
                        args.push((*s).into());
                    }
                    let params_ref: Vec<&dyn rusqlite::types::ToSql> = args.iter().map(|v| v as _).collect();
                    let n = tx.execute(&sql, params_ref.as_slice()).map_err(|e| e.to_string())?;
                    if n > 0 {
                        self.bump_acked_counter(&tx, &sid, n as i64)?;
                        acked += n as u32;
                    }
                }
            }
        }
        tx.commit().map_err(|e| e.to_string())?;
        Ok(acked)
    }

    /// Marque une séquence comme rejetée (par séance).
    pub fn mark_rejected(&self, session_id: Option<&str>, seq: i64, reason: &str) -> Result<u32, String> {
        let conn = self.connect()?;
        let now = now_iso();
        let n = match session_id {
            Some(sid) => conn.execute(
                "UPDATE outbox SET status='rejected', last_error=?, updated_at=? WHERE session_id=? AND sequence_number=? AND status IN ('inflight','pending')",
                params![reason, now, sid, seq],
            ).map_err(|e| e.to_string())?,
            None => conn.execute(
                "UPDATE outbox SET status='rejected', last_error=?, updated_at=? WHERE sequence_number=? AND status IN ('inflight','pending')",
                params![reason, now, seq],
            ).map_err(|e| e.to_string())?,
        };
        Ok(n as u32)
    }

    /// Rejette tous les blocs pending/inflight d'une séance.
    pub fn reject_session(&self, session_id: &str, reason: &str) -> Result<u32, String> {
        let conn = self.connect()?;
        let now = now_iso();
        let n = conn.execute(
            "UPDATE outbox SET status='rejected', last_error=?, updated_at=? WHERE session_id=? AND status IN ('inflight','pending')",
            params![reason, now, session_id],
        ).map_err(|e| e.to_string())?;
        Ok(n as u32)
    }

    /// Remet les blocs inflight en pending (reprise après crash).
    pub fn release_inflight(&self, session_id: Option<&str>) -> Result<u32, String> {
        let conn = self.connect()?;
        let now = now_iso();
        let n = match session_id {
            Some(sid) => conn.execute(
                "UPDATE outbox SET status='pending', updated_at=? WHERE status='inflight' AND session_id=?",
                params![now, sid],
            ).map_err(|e| e.to_string())?,
            None => conn.execute(
                "UPDATE outbox SET status='pending', updated_at=? WHERE status='inflight'",
                params![now],
            ).map_err(|e| e.to_string())?,
        };
        Ok(n as u32)
    }

    /// Statistiques des blocs en attente.
    pub fn pending_stats(&self, session_id: Option<&str>) -> Result<PendingStats, String> {
        let conn = self.connect()?;
        let count = |status: &str| -> Result<i64, String> {
            match session_id {
                Some(sid) => conn.query_row(
                    "SELECT COUNT(*) FROM outbox WHERE session_id=? AND status=?",
                    params![sid, status],
                    |r| r.get(0),
                ).map_err(|e| e.to_string()),
                None => conn.query_row(
                    "SELECT COUNT(*) FROM outbox WHERE status=?",
                    params![status],
                    |r| r.get(0),
                ).map_err(|e| e.to_string()),
            }
        };
        let mut unsent: Vec<String> = Vec::new();
        let (pending_blocks, pending_samples, pending_bytes) = match session_id {
            Some(sid) => {
                let row: (i64, i64, i64) = conn.query_row(
                    "SELECT COUNT(*), COALESCE(SUM(n_samples),0), COALESCE(SUM(LENGTH(payload)),0) FROM outbox WHERE session_id=? AND status='pending'",
                    params![sid],
                    |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)),
                ).map_err(|e| e.to_string())?;
                let mut stmt = conn.prepare(
                    "SELECT DISTINCT session_id FROM outbox WHERE session_id=? AND status IN ('pending','inflight')",
                ).map_err(|e| e.to_string())?;
                let mut iter = stmt.query_map(params![sid], |r| r.get::<_, String>(0)).map_err(|e| e.to_string())?;
                while let Some(row) = iter.next() {
                    unsent.push(row.map_err(|e| e.to_string())?);
                }
                row
            }
            None => {
                let row: (i64, i64, i64) = conn.query_row(
                    "SELECT COUNT(*), COALESCE(SUM(n_samples),0), COALESCE(SUM(LENGTH(payload)),0) FROM outbox WHERE status='pending'",
                    [],
                    |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)),
                ).map_err(|e| e.to_string())?;
                let mut stmt = conn.prepare(
                    "SELECT DISTINCT session_id FROM outbox WHERE status IN ('pending','inflight') ORDER BY session_id",
                ).map_err(|e| e.to_string())?;
                let mut iter = stmt.query_map([], |r| r.get::<_, String>(0)).map_err(|e| e.to_string())?;
                while let Some(row) = iter.next() {
                    unsent.push(row.map_err(|e| e.to_string())?);
                }
                row
            }
        };
        let acked = self.acked_count_unlocked(&conn, session_id)?;
        Ok(PendingStats {
            pending_blocks: pending_blocks as u32,
            pending_samples: pending_samples as u32,
            pending_bytes: pending_bytes as u64,
            inflight_blocks: count("inflight")? as u32,
            rejected_blocks: count("rejected")? as u32,
            acked_blocks: acked as u32,
            sessions_with_unsent: unsent,
        })
    }

    /// Supprime les blocs ackés d'une séance.
    pub fn purge_acked(&self, session_id: &str) -> Result<u32, String> {
        let conn = self.connect()?;
        let tx = conn.unchecked_transaction().map_err(|e| e.to_string())?;
        let n = tx.execute(
            "DELETE FROM outbox WHERE session_id=? AND status='acked'",
            params![session_id],
        ).map_err(|e| e.to_string())?;
        if n > 0 {
            self.bump_acked_counter(&tx, session_id, -(n as i64))?;
        }
        tx.commit().map_err(|e| e.to_string())?;
        Ok(n as u32)
    }

    /// Taille occupée par les blocs non purgés.
    pub fn size_bytes(&self) -> Result<u64, String> {
        let conn = self.connect()?;
        self.size_bytes_unlocked(&conn)
    }

    /// Séances ayant des blocs non envoyés.
    pub fn sessions_with_unsent(&self) -> Result<Vec<String>, String> {
        let conn = self.connect()?;
        let mut stmt = conn.prepare(
            "SELECT DISTINCT session_id FROM outbox WHERE status IN ('pending','inflight') ORDER BY session_id",
        ).map_err(|e| e.to_string())?;
        let mut iter = stmt.query_map([], |r| r.get::<_, String>(0)).map_err(|e| e.to_string())?;
        let mut out = Vec::new();
        while let Some(row) = iter.next() {
            out.push(row.map_err(|e| e.to_string())?);
        }
        Ok(out)
    }

    // -- sessions locales ───────────────────────────────────────────────────────

    pub fn upsert_local_session(
        &self,
        local_id: &str,
        server_id: Option<&str>,
        athlete_id: Option<&str>,
        state: Option<&str>,
    ) -> Result<(), String> {
        let conn = self.connect()?;
        let now = now_iso();
        conn.execute(
            "INSERT INTO local_sessions (local_id, server_id, athlete_id, state, created_at, updated_at)
             VALUES (?, ?, ?, ?, ?, ?)
             ON CONFLICT(local_id) DO UPDATE SET
                server_id=COALESCE(excluded.server_id, local_sessions.server_id),
                athlete_id=COALESCE(excluded.athlete_id, local_sessions.athlete_id),
                state=COALESCE(excluded.state, local_sessions.state),
                updated_at=excluded.updated_at",
            params![local_id, server_id, athlete_id, state, now, now],
        ).map_err(|e| e.to_string())?;
        Ok(())
    }

    pub fn get_local_session(&self, local_id: &str) -> Result<Option<serde_json::Value>, String> {
        let conn = self.connect()?;
        let row: Option<(String, Option<String>, Option<String>, Option<String>)> = conn.query_row(
            "SELECT local_id, server_id, athlete_id, state FROM local_sessions WHERE local_id=?",
            params![local_id],
            |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?)),
        ).ok();
        Ok(row.map(|(local_id, server_id, athlete_id, state)| {
            serde_json::json!({
                "local_id": local_id,
                "server_id": server_id,
                "athlete_id": athlete_id,
                "state": state,
            })
        }))
    }

    // -- kv ─────────────────────────────────────────────────────────────────────

    /// Liste toutes les séances locales (crash/flush/completing inclus).
    pub fn list_local_sessions(&self) -> Result<Vec<serde_json::Value>, String> {
        let conn = self.connect()?;
        let mut stmt = conn
            .prepare("SELECT local_id, server_id, athlete_id, state FROM local_sessions")
            .map_err(|e| e.to_string())?;
        let rows = stmt
            .query_map([], |row| {
                let local_id: String = row.get(0)?;
                let server_id: Option<String> = row.get(1)?;
                let athlete_id: Option<String> = row.get(2)?;
                let state: Option<String> = row.get(3)?;
                Ok(serde_json::json!({
                    "local_id": local_id,
                    "server_id": server_id,
                    "athlete_id": athlete_id,
                    "state": state,
                }))
            })
            .map_err(|e| e.to_string())?;
        let mut out = Vec::new();
        for r in rows {
            out.push(r.map_err(|e| e.to_string())?);
        }
        Ok(out)
    }

    pub fn get_kv(&self, key: &str) -> Result<Option<String>, String> {
        let conn = self.connect()?;
        let val: Option<String> = conn.query_row(
            "SELECT value FROM kv WHERE key=?", params![key], |r| r.get(0),
        ).ok();
        Ok(val)
    }

    pub fn set_kv(&self, key: &str, value: Option<&str>) -> Result<(), String> {
        let conn = self.connect()?;
        match value {
            Some(v) => {
                conn.execute(
                    "INSERT INTO kv (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value=excluded.value",
                    params![key, v],
                ).map_err(|e| e.to_string())?;
            }
            None => {
                conn.execute("DELETE FROM kv WHERE key=?", params![key]).map_err(|e| e.to_string())?;
            }
        }
        Ok(())
    }

    // -- annotations ─────────────────────────────────────────────────────────────

    pub fn enqueue_annotation(&self, session_id: &str, payload_json: &str) -> Result<i64, String> {
        let conn = self.connect()?;
        let now = now_iso();
        conn.execute(
            "INSERT INTO annotations_outbox (session_id, payload, status, attempts, last_error, created_at, updated_at)
             VALUES (?, ?, 'pending', 0, NULL, ?, ?)",
            params![session_id, payload_json.as_bytes(), now, now],
        ).map_err(|e| e.to_string())?;
        Ok(conn.last_insert_rowid())
    }

    pub fn annotation_count(&self, session_id: &str) -> Result<i64, String> {
        let conn = self.connect()?;
        let n: i64 = conn.query_row(
            "SELECT COUNT(*) FROM annotations_outbox WHERE session_id=?",
            params![session_id],
            |r| r.get(0),
        ).map_err(|e| e.to_string())?;
        Ok(n)
    }

    /// Reserve le fichier (0600).
    pub fn ensure_private_file(&self) {
        let _ = self.ensure_dirs();
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            if let Ok(_md) = std::fs::metadata(&self.path) {
                let _ = std::fs::set_permissions(&self.path, std::fs::Permissions::from_mode(0o600));
            }
        }
    }

    pub fn path(&self) -> &Path {
        &self.path
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn tmp_path() -> PathBuf {
        let dir = std::env::temp_dir().join(format!("sensor-relay-test-outbox-{}", uuid::Uuid::new_v4()));
        std::fs::create_dir_all(&dir).unwrap();
        dir.join("outbox.db")
    }

    #[test]
    fn enqueue_load_and_claim() {
        let path = tmp_path();
        let store = OutboxStore::new(path.clone(), 2048);
        let gz = b"fake-gzip".to_vec();
        let id = store.enqueue("sess-1", "dev-1", "emg_raw", 0, &gz, 100).unwrap();
        assert!(id > 0);
        assert_eq!(store.load_sequence("sess-1", "dev-1", "emg_raw").unwrap(), Some(0));
        let batch = store.claim_batch("sess-1", 10, None).unwrap();
        assert_eq!(batch.len(), 1);
        assert_eq!(batch[0].id, id);
        assert_eq!(batch[0].sequence_number, 0);
        store.release_inflight(Some("sess-1")).unwrap();
        let stats = store.pending_stats(Some("sess-1")).unwrap();
        assert_eq!(stats.pending_blocks, 1);
        assert_eq!(stats.pending_samples, 100);
        std::fs::remove_dir_all(path.parent().unwrap()).ok();
    }
}
