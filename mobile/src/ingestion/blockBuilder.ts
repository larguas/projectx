/**
 * Builder de blocs d'acquisition — logique pure (testée sans device).
 *
 * Regroupe les échantillons reçus du capteur en blocs du protocole v1.0
 * (miroir du `pipeline.rs` du module PC) : un bloc est émis quand le buffer
 * atteint `sampleRate × blockDurationMs / 1000` échantillons. Un bloc partiel
 * est flushé à la pause / l'arrêt (PROTOCOL.md §5.3).
 *
 * Un seul `data_type` par bloc (décision structurante PROTOCOL.md §2) ; la
 * numérotation de séquence par (device, data_type) est déléguée à
 * `SequenceCounter` (idempotence côté backend).
 */

import {
  PROTOCOL_VERSION,
  type AcquisitionBlock,
  type BlockDataType,
} from './types';
import type { SequenceCounter } from './sequenceCounter';

/** Paramètres fixes d'un flux (device, canal, séance). */
export interface BlockBuilderConfig {
  sessionId: string;
  deviceId: string;
  dataType: BlockDataType;
  channelId: string;
  units: string;
  /** Fréquence d'échantillonnage déclarée (Hz) — valeur mesurée ou nominale. */
  sampleRateHz: number;
  /** Durée cible d'un bloc en ms (100–500 ms recommandé). */
  blockDurationMs: number;
  /** Modèle du capteur (metadata.device_model). */
  deviceModel?: string;
  /** Version du client (metadata.client_version + en-tête X-Client-Version). */
  clientVersion: string;
}

/** Échantillon horodaté à la réception (horloge client, ms Unix). */
export interface TimedSample {
  value: number;
  receivedAtMs: number;
}

/**
 * Machine à blocs : ajouter des échantillons, récupérer les blocs complets,
 * flusher le résidu.
 */
export class BlockBuilder {
  private readonly config: BlockBuilderConfig;
  private readonly counter: SequenceCounter;
  private buffer: number[] = [];
  private firstSampleMs: number | null = null;
  private readonly targetSamples: number;

  constructor(config: BlockBuilderConfig, counter: SequenceCounter) {
    this.config = config;
    this.counter = counter;
    // Nombre d'échantillons par bloc : sampleRate × durée / 1000, arrondi au
    // supérieur (au moins 1). Ex. 331 Hz × 200 ms → 67 échantillons.
    this.targetSamples = Math.max(
      1,
      Math.ceil((config.sampleRateHz * config.blockDurationMs) / 1000),
    );
  }

  /** Nombre d'échantillons actuellement en buffer. */
  get bufferedSamples(): number {
    return this.buffer.length;
  }

  /** Nombre d'échantillons ciblés par bloc. */
  get blockSize(): number {
    return this.targetSamples;
  }

  /**
   * Ajoute un échantillon. Retourne un bloc dès que le buffer est plein,
   * `null` sinon. Un seul bloc par appel (le débit est modéré : ~5 blocs/s).
   */
  addSample(sample: TimedSample): AcquisitionBlock | null {
    this.buffer.push(sample.value);
    if (this.firstSampleMs === null) this.firstSampleMs = sample.receivedAtMs;

    if (this.buffer.length >= this.targetSamples) {
      return this.emitBlock();
    }
    return null;
  }

  /**
   * Flush le buffer partiel (pause / arrêt / déconnexion). Retourne un bloc
   * s'il contenait au moins un échantillon, `null` sinon.
   */
  flush(): AcquisitionBlock | null {
    if (this.buffer.length === 0) return null;
    return this.emitBlock();
  }

  /** Vide le buffer sans émettre (annulation de séance). */
  discard(): void {
    this.buffer = [];
    this.firstSampleMs = null;
  }

  /** Émet le bloc courant et remet le buffer à zéro. */
  private emitBlock(): AcquisitionBlock {
    const samples = this.buffer;
    const acquisitionMs = this.firstSampleMs ?? Date.now();
    this.buffer = [];
    this.firstSampleMs = null;

    return {
      protocol_version: PROTOCOL_VERSION,
      session_id: this.config.sessionId,
      device_id: this.config.deviceId,
      sequence_number: this.counter.next(this.config.deviceId, this.config.dataType),
      acquisition_timestamp: new Date(acquisitionMs).toISOString(),
      // client_sent_at est recueilli au moment de l'envoi par l'uploader.
      client_sent_at: new Date(acquisitionMs).toISOString(),
      sample_rate: this.config.sampleRateHz,
      data_type: this.config.dataType,
      channels: [
        {
          channel_id: this.config.channelId,
          units: this.config.units,
          samples,
        },
      ],
      metadata: {
        source: 'mobile',
        connection_type: 'ble',
        device_model: this.config.deviceModel,
        client_version: this.config.clientVersion,
      },
    };
  }
}