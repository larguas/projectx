/**
 * Uploader d'ingestion — boucle d'envoi des blocs de l'outbox vers
 * `POST /api/v1/sessions/{id}/data/` (miroir de `uploader.rs` du module PC).
 *
 * Fonctionnement :
 * - boucle toutes les `intervalMs` (défaut 1 s) ;
 * - récupère jusqu'à `maxBlocksPerRequest` blocs en attente (limite serveur
 *   lue via `GET /api/v1/protocol/`, défaut 20) ;
 * - recomposition : décompresse chaque bloc, rafraîchit `client_sent_at`
 *   (instant d'envoi réel), regroupe en tableau JSON, recompresse
 *   (`Content-Encoding: gzip`) ;
 * - en-têtes protocole : `X-Protocol-Version`, `X-Client-Type: mobile`,
 *   `X-Client-Version` ;
 * - gestion des réponses : 200 (accusé), 401 (refresh unique + relance),
 *   409 (conflit de contenu = rejet définitif ; séance pas encore `recording`
 *   = retry), 426 (protocole obsolète = arrêt), réseau/5xx (retry).
 */

import { ensureFreshAccessToken } from '@/auth/refresh';
import { env } from '@/lib/env';
import { gzipSync, gunzipSync } from 'fflate';

import {
  fetchPendingForUpload,
  markAcked,
  markRejected,
  markTransientFailure,
} from './outbox';
import { PROTOCOL_VERSION } from './types';
import type { IngestionReport } from './types';

/** Limites du protocole (renseignées par `GET /api/v1/protocol/`). */
export interface ProtocolLimits {
  maxBlocksPerRequest: number;
  maxBlockBytes: number;
  maxSamplesPerBlock: number;
}

/** Limites par défaut si le serveur n'est pas joignable (valeurs backend). */
const DEFAULT_LIMITS: ProtocolLimits = {
  maxBlocksPerRequest: 20,
  maxBlockBytes: 1_000_000,
  maxSamplesPerBlock: 5000,
};

/** État exposé à l'UI (badge « N blocs en attente », erreurs). */
export interface UploaderStats {
  pending: number;
  lastError: string | null;
  lastSuccessAt: number | null;
  uploading: boolean;
}

type StatsListener = (stats: UploaderStats) => void;

/** Intervalle entre deux passes d'envoi (ms). */
const UPLOAD_INTERVAL_MS = 1000;

/**
 * Uploader lié à une séance. `start()` lance la boucle, `stop()` l'arrête
 * proprement (les blocs restants sont conservés dans la file).
 */
export class IngestionUploader {
  private readonly sessionId: string;
  private limits: ProtocolLimits = DEFAULT_LIMITS;
  private timer: ReturnType<typeof setInterval> | null = null;
  private running = false;
  private uploadInFlight = false;
  private listeners = new Set<StatsListener>();
  private stats: UploaderStats = {
    pending: 0,
    lastError: null,
    lastSuccessAt: null,
    uploading: false,
  };
  private stopped = false;

  constructor(sessionId: string) {
    this.sessionId = sessionId;
  }

  /** Abonne l'UI aux statistiques (retourne le désabonnement). */
  onStats(listener: StatsListener): () => void {
    this.listeners.add(listener);
    listener(this.stats);
    return () => this.listeners.delete(listener);
  }

  /** Démarre la boucle d'envoi + récupère les limites du protocole. */
  async start(): Promise<void> {
    if (this.running) return;
    this.running = true;
    this.stopped = false;
    void this.refreshLimits();
    this.timer = setInterval(() => {
      void this.tick();
    }, UPLOAD_INTERVAL_MS);
    // Première passe immédiate (ne pas attendre 1 s).
    void this.tick();
  }

  /** Arrête la boucle (les blocs en attente restent dans la file). */
  stop(): void {
    this.stopped = true;
    this.running = false;
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }

  /** Force une passe d'envoi immédiate (ex. retour réseau). */
  async flushNow(): Promise<void> {
    await this.tick();
  }

  /** Récupère les limites du protocole (`GET /api/v1/protocol/`, public). */
  private async refreshLimits(): Promise<void> {
    try {
      const response = await fetch(`${env.apiBaseUrl}/api/v1/protocol/`);
      if (!response.ok) return;
      // ProtocolInfo : limites au premier niveau (max_block_bytes, etc.).
      const data = (await response.json()) as {
        max_blocks_per_request?: number;
        max_block_bytes?: number;
        max_samples_per_block?: number;
      };
      this.limits = {
        maxBlocksPerRequest: data.max_blocks_per_request ?? DEFAULT_LIMITS.maxBlocksPerRequest,
        maxBlockBytes: data.max_block_bytes ?? DEFAULT_LIMITS.maxBlockBytes,
        maxSamplesPerBlock: data.max_samples_per_block ?? DEFAULT_LIMITS.maxSamplesPerBlock,
      };
    } catch {
      // Serveur injoignable : on garde les limites par défaut.
    }
  }

  /** Une passe : envoyer ce qui est en attente (au plus une requête par passe). */
  private async tick(): Promise<void> {
    if (!this.running || this.uploadInFlight || this.stopped) return;
    this.uploadInFlight = true;
    this.setStats({ uploading: true });

    try {
      const batches = await fetchPendingForUpload(
        this.sessionId,
        this.limits.maxBlocksPerRequest,
      );
      for (const batch of batches) {
        if (this.stopped) break;
        await this.uploadBatch(batch.sessionId, batch.blocks);
      }
      const { countPending } = await import('./outbox');
      const pending = await countPending(this.sessionId);
      this.setStats({ pending });
    } catch (error) {
      this.setStats({
        lastError: error instanceof Error ? error.message : 'upload_error',
      });
    } finally {
      this.uploadInFlight = false;
      this.setStats({ uploading: false });
    }
  }

  /** Envoie un lot de blocs (déjà gzippés individuellement) et accuse réception. */
  private async uploadBatch(
    sessionId: string,
    blocks: import('./outbox').OutboxBlock[],
  ): Promise<void> {
    if (blocks.length === 0) return;

    // Recomposition : décompresser, rafraîchir client_sent_at, recompresser.
    const nowIso = new Date().toISOString();
    const decoded = blocks.map((block) => {
      const json = new TextDecoder().decode(gunzipSync(block.payload));
      const parsed = JSON.parse(json) as Record<string, unknown>;
      parsed.client_sent_at = nowIso;
      return parsed;
    });
    const body = gzipSync(new TextEncoder().encode(JSON.stringify(decoded)));

    const url = `${env.apiBaseUrl}/api/v1/sessions/${sessionId}/data/`;
    const buildHeaders = (token: string | null): Record<string, string> => ({
      'Content-Type': 'application/json',
      'Content-Encoding': 'gzip',
      'X-Protocol-Version': PROTOCOL_VERSION,
      'X-Client-Type': 'mobile',
      'X-Client-Version': env.clientVersion,
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    });

    let token = await ensureFreshAccessToken();
    let response = await fetch(url, {
      method: 'POST',
      headers: buildHeaders(token),
      body: body as unknown as BodyInit,
    });

    // 401 : refresh unique puis relance (même motif que le client API).
    if (response.status === 401) {
      token = await ensureFreshAccessToken();
      if (!token) return; // Session morte : les blocs repartiront à la connexion.
      response = await fetch(url, {
        method: 'POST',
        headers: buildHeaders(token),
        body: body as unknown as BodyInit,
      });
    }

    if (response.status === 200) {
      const report = (await response.json()) as IngestionReport;
      this.applyReport(blocks, report);
      this.setStats({ lastSuccessAt: Date.now(), lastError: null });
      return;
    }

    if (response.status === 409) {
      // 409 avec rapport : conflits de contenu (rejets définitifs) ;
      // 409 sans rapport (ex. `not_recording`) : retry plus tard.
      try {
        const errorBody = (await response.json()) as { error?: { code?: string; details?: unknown } };
        const details = errorBody.error?.details as { report?: IngestionReport } | undefined;
        if (details?.report) {
          this.applyReport(blocks, details.report);
          return;
        }
      } catch {
        // Corps illisible : retry transitoire.
      }
      for (const block of blocks) {
        await markTransientFailure(block.id, 'conflict_not_recording');
      }
      return;
    }

    if (response.status === 426) {
      // Protocole obsolète : inutile de réessayer en boucle.
      this.setStats({ lastError: 'protocol_upgrade_required' });
      this.stop();
      return;
    }

    // Réseau, 429, 5xx : tous les blocs du lot repartiront plus tard.
    const message = `http_${response.status}`;
    for (const block of blocks) {
      await markTransientFailure(block.id, message);
    }
    this.setStats({ lastError: message });
  }

  /** Applique l'accusé de réception : ack des reçus/doublons, rejet des conflictuels. */
  private async applyReport(
    blocks: import('./outbox').OutboxBlock[],
    report: IngestionReport,
  ): Promise<void> {
    const acked = new Set([...(report.received ?? []), ...(report.duplicates ?? [])]);
    const rejected = new Map(
      (report.rejected ?? []).map((item) => [item.sequence_number, item.reason]),
    );

    const ackedIds: number[] = [];
    for (const block of blocks) {
      if (acked.has(block.sequenceNumber)) {
        ackedIds.push(block.id);
      } else if (rejected.has(block.sequenceNumber)) {
        await markRejected(block.id, rejected.get(block.sequenceNumber) ?? 'rejected');
      } else {
        // Séquence absente de l'accusé : échec transitoire (retry).
        await markTransientFailure(block.id, 'missing_in_report');
      }
    }
    await markAcked(ackedIds);
  }

  private setStats(partial: Partial<UploaderStats>): void {
    this.stats = { ...this.stats, ...partial };
    for (const listener of this.listeners) listener(this.stats);
  }
}