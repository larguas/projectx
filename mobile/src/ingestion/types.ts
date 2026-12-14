/**
 * Types du bloc d'acquisition — protocole v1.0.
 *
 * Miroir TypeScript de `shared/protocol/block.schema.json` (JSON Schema
 * 2020-12). Le schéma reste l'autorité ; ce fichier le typage pour le client
 * mobile. Toute évolution du schéma impose une mise à jour ici (et
 * `make api-client` côté API).
 */

/** Types de signal acceptés par le backend (enum du schéma). */
export type BlockDataType = 'emg_raw' | 'emg_rectified' | 'emg_envelope' | 'imu_accel' | 'imu_gyro';

/** Origine du client (enum du schéma). */
export type BlockSource = 'pc_agent' | 'mobile' | 'import';

/** Connexion capteur → client (enum du schéma). */
export type BlockConnectionType = 'ble' | 'usb' | 'serial' | 'other';

/** Un canal au sein d'un bloc : échantillons + unité. */
export interface BlockChannel {
  channel_id: string;
  units: string;
  samples: number[];
}

/** Métadonnées optionnelles d'un bloc. */
export interface BlockMetadata {
  source?: BlockSource;
  connection_type?: BlockConnectionType;
  device_model?: string;
  client_version?: string;
  [key: string]: unknown;
}

/**
 * Bloc complet envoyé à `POST /api/v1/sessions/{id}/data/`.
 * Champs obligatoires = `required` du schéma ; `received_at` est ajouté par
 * le serveur et n'est jamais envoyé.
 */
export interface AcquisitionBlock {
  protocol_version: '1.0';
  session_id: string;
  device_id: string;
  /** Par (device, data_type), strictement croissant — idempotence. */
  sequence_number: number;
  /** Début du bloc, horloge client, UTC ISO-8601. */
  acquisition_timestamp: string;
  /** Instant d'envoi, horloge client, UTC ISO-8601. */
  client_sent_at: string;
  sample_rate: number;
  data_type: BlockDataType;
  channels: BlockChannel[];
  calibration?: Record<string, unknown>;
  metadata?: BlockMetadata;
  sample_timestamps?: number[];
  dropped_samples?: number;
}

/** Corps d'une requête d'ingestion : un bloc ou un tableau (≤ 20). */
export type IngestionPayload = AcquisitionBlock | AcquisitionBlock[];

/** Réponse du backend (`IngestReport`). */
export interface IngestionReport {
  received: number[];
  duplicates: number[];
  rejected: { sequence_number: number; reason: string; kind?: string }[];
  next_expected?: number;
  warnings?: string[];
}

/** Version du protocole émise par ce client (en-tête X-Protocol-Version). */
export const PROTOCOL_VERSION = '1.0' as const;

/** Durée cible d'un bloc en millisecondes (100–500 ms selon PROTOCOL.md). */
export const DEFAULT_BLOCK_DURATION_MS = 200;