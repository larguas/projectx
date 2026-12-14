/**
 * Import CSV sans capteur (F17) — client API et utilitaires.
 *
 * Le fichier part en `multipart/form-data` ; `channel_mapping` est la JSON
 * string `[{"column": …, "channel_id": …}]`. Le traitement est asynchrone
 * (task Celery) : l'état se consulte via le détail du job (polling).
 */

import { useQuery } from '@tanstack/react-query';

import { api, toApiError } from '@/api/client';
import type { components } from '@/api/schema';

type Schemas = components['schemas'];

/** Spécification du format importable : règles, séparateurs, taille max… */
export type ImportFormat = Schemas['ImportFormat'];
/** Accusé de création d'un job (202) : identifiant + statut initial. */
export type ImportJobAccepted = Schemas['ImportJobAccepted'];
/** Détail d'un job d'import. */
export type ImportJob = Schemas['ImportJob'];

/** Une colonne de données mappée sur un canal (`channel_mapping`). */
export interface ChannelMappingEntry {
  column: string;
  channelId: number;
}

/** Entrée du formulaire de création d'import. */
export interface CreateImportInput {
  /** URI du fichier choisi (document picker). */
  fileUri: string;
  fileName: string;
  athleteId: string;
  deviceId?: string;
  setupId?: string;
  sampleRate: number;
  dataType: string;
  units: string;
  channelMapping: ChannelMappingEntry[];
  timestampBase?: string;
}

/** Spécification du format importable (source unique des règles). */
export async function getImportFormat(): Promise<ImportFormat> {
  const { data, error, response } = await api.GET('/api/v1/imports/format/');
  if (error || !data) throw toApiError(response.status, error);
  return data as ImportFormat;
}

/**
 * Crée un job d'import (202). Erreurs stables : `validation_error` (400),
 * `mapping_mismatch`, `unknown_channel`, `unsupported_data_type`, `forbidden`
 * (403). Le `FormData` natif est sérialisé tel quel par `openapi-fetch`.
 */
export async function createImport(input: CreateImportInput): Promise<ImportJobAccepted> {
  const form = new FormData();
  // React Native : un fichier se référence par { uri, name, type }.
  form.append('file', {
    uri: input.fileUri,
    name: input.fileName,
    type: 'text/csv',
  } as unknown as Blob);
  form.append('athlete_id', input.athleteId);
  if (input.deviceId) form.append('device_id', input.deviceId);
  if (input.setupId) form.append('setup_id', input.setupId);
  form.append('sample_rate', String(input.sampleRate));
  form.append('data_type', input.dataType);
  form.append('units', input.units);
  form.append(
    'channel_mapping',
    JSON.stringify(
      input.channelMapping.map((entry) => ({
        column: entry.column,
        channel_id: entry.channelId,
      })),
    ),
  );
  if (input.timestampBase) form.append('timestamp_base', input.timestampBase);

  // Le type généré décrit la FORME du corps ; le multipart exige un `FormData`
  // natif que `openapi-fetch` sérialise tel quel (même contournement que le
  // frontend).
  const body = form as unknown as Schemas['ImportCreateRequest'];
  const { data, error, response } = await api.POST('/api/v1/imports/', { body });
  if (error || !data) throw toApiError(response.status, error);
  return data as ImportJobAccepted;
}

/** Détail d'un job (statut, stats, séance créée, message). */
export async function getImportJob(id: string): Promise<ImportJob> {
  const { data, error, response } = await api.GET('/api/v1/imports/{id}/', {
    params: { path: { id } },
  });
  if (error || !data) throw toApiError(response.status, error);
  return data as ImportJob;
}

/** Intervalle de sondage tant que le job est en cours. */
const POLL_INTERVAL_MS = 3000;

/** Statuts « en cours » : le polling continue. */
const ACTIVE_STATUSES: readonly ImportJob['status'][] = ['pending', 'processing'];

/**
 * Suit un job d'import : le `refetchInterval` n'est actif que pendant
 * `pending`/`processing` (0 sinon — le polling s'arrête de lui-même).
 */
export function useImportJob(jobId: string | null) {
  const query = useQuery({
    queryKey: ['imports', jobId ?? 'none'],
    enabled: jobId != null,
    queryFn: () => getImportJob(jobId as string),
    refetchInterval: (current) => {
      const status = current.state.data?.status;
      return status && ACTIVE_STATUSES.includes(status) ? POLL_INTERVAL_MS : 0;
    },
  });

  const data = query.data;
  const isProcessing = !data ? query.isPending : ACTIVE_STATUSES.includes(data.status);

  return { data, isProcessing, error: query.error, refetch: query.refetch };
}

// --- Aperçu local du fichier (port de `csvPreview.ts` frontend) ----------------

/** Nombre d'octets lus pour l'aperçu (jamais le fichier entier en mémoire). */
export const PREVIEW_BYTES = 65536;

/** En-tête analysé : colonne horodatage + colonnes de données restantes. */
export interface ParsedHeader {
  /** Nom exact de la colonne horodatage détectée. */
  timestamp: string;
  /** Colonnes de données (toutes sauf la colonne horodatage). */
  dataColumns: string[];
}

/** Taille lisible d'un fichier (affichage seul). */
export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} o`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} Ko`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} Mo`;
}

/** Séparateur accepté le plus fréquent dans la ligne d'en-tête (règle v1). */
export function detectSeparator(headerLine: string, candidates: readonly string[]): string {
  let best = ',';
  let bestCount = -1;
  for (const candidate of candidates) {
    const count = headerLine.split(candidate).length - 1;
    if (count > bestCount) {
      best = candidate;
      bestCount = count;
    }
  }
  return best;
}

/**
 * Analyse la ligne d'en-tête : repère la colonne horodatage (noms acceptés par
 * le format, insensible à la casse) et renvoie les colonnes de données.
 * `null` si aucune colonne horodatage n'est reconnue.
 */
export function parseHeader(previewText: string, format: ImportFormat): ParsedHeader | null {
  const lines = previewText
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
  const headerLine = lines[0];
  if (!headerLine) return null;

  const separator = detectSeparator(headerLine, format.separators);
  const cells = headerLine
    .split(separator)
    .map((cell) => cell.trim())
    .filter(Boolean);
  const accepted = format.timestamp_columns.map((name) => name.toLowerCase());
  const timestampIndex = cells.findIndex((cell) => accepted.includes(cell.toLowerCase()));
  const timestamp = timestampIndex >= 0 ? cells[timestampIndex] : undefined;
  if (timestamp === undefined || cells.length < 2) return null;

  return {
    timestamp,
    dataColumns: cells.filter((_, index) => index !== timestampIndex),
  };
}