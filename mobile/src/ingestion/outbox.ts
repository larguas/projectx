/**
 * Outbox SQLite — persistance des blocs avant envoi (miroir du `outbox.rs`
 * du module PC : write-before-send).
 *
 * Garanties :
 * - aucun bloc perdu si l'app est tuée pendant une séance (SQLite transactionnel) ;
 * - idempotence : contrainte UNIQUE (session, device, data_type, séquence) +
 *   INSERT OR IGNORE ;
 * - reprise : les compteurs de séquence sont persistés et rejoués au démarrage
 *   d'une nouvelle acquisition ;
 * - les payloads sont stockés déjà gzippés (format `Content-Encoding: gzip`),
 *   l'uploader les repasse tels quels.
 */

import * as SQLite from 'expo-sqlite';
import { gzipSync } from 'fflate';

import type { AcquisitionBlock } from './types';

/** Statuts d'un bloc dans la file. */
export type OutboxStatus = 'pending' | 'inflight' | 'acked' | 'rejected';

/** Bloc tel que stocké dans la file. */
export interface OutboxBlock {
  id: number;
  sessionId: string;
  deviceId: string;
  dataType: string;
  sequenceNumber: number;
  /** Payload JSON déjà gzippé (prêt pour `Content-Encoding: gzip`). */
  payload: Uint8Array;
  nSamples: number;
  acquisitionTimestamp: string;
  attempts: number;
  lastError: string | null;
}

/** Un bloc en attente d'envoi, regroupé par séance pour l'uploader. */
export interface PendingBatch {
  sessionId: string;
  blocks: OutboxBlock[];
}

const DB_NAME = 'emg-outbox.db';

/** Délai au-delà duquel un bloc `inflight` est repris (uploader tué). */
const INFLIGHT_STALE_MS = 60_000;

let dbPromise: Promise<SQLite.SQLiteDatabase> | null = null;

/** Ouvre (une seule fois) la base de la file d'attente. */
export function getOutboxDb(): Promise<SQLite.SQLiteDatabase> {
  if (!dbPromise) {
    dbPromise = (async () => {
      const db = await SQLite.openDatabaseAsync(DB_NAME);
      await db.execAsync(`
        PRAGMA journal_mode = WAL;
        CREATE TABLE IF NOT EXISTS blocks (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          session_id TEXT NOT NULL,
          device_id TEXT NOT NULL,
          data_type TEXT NOT NULL,
          sequence_number INTEGER NOT NULL,
          payload BLOB NOT NULL,
          n_samples INTEGER NOT NULL,
          acquisition_timestamp TEXT NOT NULL,
          status TEXT NOT NULL DEFAULT 'pending',
          attempts INTEGER NOT NULL DEFAULT 0,
          last_error TEXT,
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL,
          UNIQUE(session_id, device_id, data_type, sequence_number)
        );
        CREATE INDEX IF NOT EXISTS idx_blocks_pending
          ON blocks(session_id, status, id);
        CREATE TABLE IF NOT EXISTS sequence_counters (
          device_id TEXT NOT NULL,
          data_type TEXT NOT NULL,
          last_sequence INTEGER NOT NULL DEFAULT -1,
          PRIMARY KEY (device_id, data_type)
        );
      `);
      return db;
    })();
  }
  return dbPromise;
}

/**
 * Ajoute des blocs à la file (write-before-send). Les doublons de séquence
 * sont ignorés (idempotence) ; les compteurs de séquence sont mis à jour.
 */
export async function enqueueBlocks(blocks: AcquisitionBlock[]): Promise<void> {
  if (blocks.length === 0) return;
  const db = await getOutboxDb();
  const now = new Date().toISOString();

  await db.withTransactionAsync(async () => {
    for (const block of blocks) {
      const json = new TextEncoder().encode(JSON.stringify(block));
      const payload = gzipSync(json);
      await db.runAsync(
        `INSERT OR IGNORE INTO blocks
           (session_id, device_id, data_type, sequence_number, payload,
            n_samples, acquisition_timestamp, status, attempts, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, 'pending', 0, ?, ?)`,
        block.session_id,
        block.device_id,
        block.data_type,
        block.sequence_number,
        payload,
        block.channels.reduce((total, channel) => total + channel.samples.length, 0),
        block.acquisition_timestamp,
        now,
        now,
      );
      await db.runAsync(
        `INSERT INTO sequence_counters (device_id, data_type, last_sequence)
         VALUES (?, ?, ?)
         ON CONFLICT(device_id, data_type) DO UPDATE
           SET last_sequence = MAX(last_sequence, excluded.last_sequence)`,
        block.device_id,
        block.data_type,
        block.sequence_number,
      );
    }
  });
}

/**
 * Retourne les blocs en attente pour une séance, groupés par flux, en les
 * marquant `inflight`. Les `inflight` périmés (> 60 s) sont repris.
 */
export async function fetchPendingForUpload(
  sessionId: string,
  maxBlocks: number,
): Promise<PendingBatch[]> {
  const db = await getOutboxDb();
  const now = new Date().toISOString();
  const staleThreshold = new Date(Date.now() - INFLIGHT_STALE_MS).toISOString();

  // Reprend les blocs restés `inflight` (uploader tué entre-temps).
  await db.runAsync(
    `UPDATE blocks SET status = 'pending', updated_at = ?
     WHERE session_id = ? AND status = 'inflight' AND updated_at < ?`,
    now,
    sessionId,
    staleThreshold,
  );

  const rows = await db.getAllAsync<{
    id: number;
    session_id: string;
    device_id: string;
    data_type: string;
    sequence_number: number;
    payload: Uint8Array;
    n_samples: number;
    acquisition_timestamp: string;
    attempts: number;
    last_error: string | null;
  }>(
    `SELECT id, session_id, device_id, data_type, sequence_number, payload,
            n_samples, acquisition_timestamp, attempts, last_error
     FROM blocks
     WHERE session_id = ? AND status = 'pending'
     ORDER BY id ASC
     LIMIT ?`,
    sessionId,
    maxBlocks,
  );

  if (rows.length === 0) return [];

  const ids = rows.map((row) => row.id);
  const placeholders = ids.map(() => '?').join(',');
  await db.runAsync(
    `UPDATE blocks SET status = 'inflight', updated_at = ? WHERE id IN (${placeholders})`,
    now,
    ...ids,
  );

  const bySession = new Map<string, OutboxBlock[]>();
  for (const row of rows) {
    const list = bySession.get(row.session_id) ?? [];
    list.push({
      id: row.id,
      sessionId: row.session_id,
      deviceId: row.device_id,
      dataType: row.data_type,
      sequenceNumber: row.sequence_number,
      payload: row.payload,
      nSamples: row.n_samples,
      acquisitionTimestamp: row.acquisition_timestamp,
      attempts: row.attempts,
      lastError: row.last_error,
    });
    bySession.set(row.session_id, list);
  }

  return [...bySession.entries()].map(([sid, blocks]) => ({ sessionId: sid, blocks }));
}

/** Marque des blocs comme acceptés (received ou duplicates). */
export async function markAcked(ids: number[]): Promise<void> {
  if (ids.length === 0) return;
  const db = await getOutboxDb();
  const placeholders = ids.map(() => '?').join(',');
  await db.runAsync(
    `UPDATE blocks SET status = 'acked', updated_at = ? WHERE id IN (${placeholders})`,
    new Date().toISOString(),
    ...ids,
  );
}

/** Marque un bloc comme rejeté définitivement (conflit de contenu, 409). */
export async function markRejected(id: number, reason: string): Promise<void> {
  const db = await getOutboxDb();
  await db.runAsync(
    `UPDATE blocks SET status = 'rejected', last_error = ?, updated_at = ? WHERE id = ?`,
    reason,
    new Date().toISOString(),
    id,
  );
}

/** Enregistre un échec transitoire (réseau, 5xx) : le bloc repasse `pending`. */
export async function markTransientFailure(id: number, error: string): Promise<void> {
  const db = await getOutboxDb();
  await db.runAsync(
    `UPDATE blocks SET status = 'pending', attempts = attempts + 1,
            last_error = ?, updated_at = ?
     WHERE id = ?`,
    error,
    new Date().toISOString(),
    id,
  );
}

/** Nombre de blocs en attente d'envoi (toutes séances ou une seule). */
export async function countPending(sessionId?: string): Promise<number> {
  const db = await getOutboxDb();
  if (sessionId) {
    const row = await db.getFirstAsync<{ count: number }>(
      `SELECT COUNT(*) AS count FROM blocks
       WHERE session_id = ? AND status IN ('pending', 'inflight')`,
      sessionId,
    );
    return row?.count ?? 0;
  }
  const row = await db.getFirstAsync<{ count: number }>(
    `SELECT COUNT(*) AS count FROM blocks WHERE status IN ('pending', 'inflight')`,
  );
  return row?.count ?? 0;
}

/** Dernière séquence émise pour un flux (reprise après fermeture de l'app). */
export async function getLastSequence(
  deviceId: string,
  dataType: string,
): Promise<number> {
  const db = await getOutboxDb();
  const row = await db.getFirstAsync<{ last_sequence: number }>(
    `SELECT last_sequence FROM sequence_counters WHERE device_id = ? AND data_type = ?`,
    deviceId,
    dataType,
  );
  return row?.last_sequence ?? -1;
}

/** Purge les blocs acceptés/rejetés depuis `olderThanMs` (nettoyage). */
export async function purgeSettledBlocks(olderThanMs = 24 * 60 * 60 * 1000): Promise<void> {
  const db = await getOutboxDb();
  const threshold = new Date(Date.now() - olderThanMs).toISOString();
  await db.runAsync(
    `DELETE FROM blocks WHERE status IN ('acked', 'rejected') AND updated_at < ?`,
    threshold,
  );
}