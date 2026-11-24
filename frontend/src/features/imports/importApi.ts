import { api, ApiError, toApiError } from '@/api/client'
import type { components } from '@/api/schema'

type Schemas = components['schemas']

/** Spécification du format CSV v1 (`GET /imports/format/`). */
export type ImportFormatData = Schemas['ImportFormat']
/** Accusé de création d'un job (202) : identifiant + statut initial. */
export type ImportJobAccepted = Schemas['ImportJobAccepted']
/** Détail d'un job d'import (`GET /imports/{id}/`) — alimente le suivi. */
export type ImportJobData = Schemas['ImportJob']

/** Statut d'un job (même enum que les rapports : pending/processing/completed/failed). */
export type ImportJobStatus = Schemas['SessionReportStatusEnum']

/** Type de flux accepté par l'import (enum protocole). */
export type ImportDataType = Schemas['DataTypeEnum']

/** Une colonne de données mappée sur un canal (`channel_mapping`). */
export interface ImportChannelMapping {
  /** Nom exact de la colonne dans l'en-tête du CSV. */
  column: string
  /** Numéro de canal (≥ 1, unique par colonne). */
  channelId: number
}

/** Corps ergonomique de création d'un job d'import (`POST /imports/`, multipart). */
export interface CreateImportInput {
  file: File
  athleteId: string
  deviceId?: string | null
  setupId?: string | null
  sampleRate: number
  dataType: ImportDataType
  units: string
  channelMapping: ReadonlyArray<ImportChannelMapping>
  timestampBase?: string
}

type ApiResult<TData> = { data?: TData; error?: unknown; response: Response }

/** Appelle un endpoint et renvoie les données typées (même convention que `sessionApi`). */
async function call<TData>(fn: () => Promise<ApiResult<TData>>): Promise<TData> {
  let result: ApiResult<TData>
  try {
    result = await fn()
  } catch {
    throw ApiError.network()
  }
  if (!result.response.ok || result.data === undefined) {
    throw toApiError(result.response.status, result.error)
  }
  return result.data
}

/** Spécification du format importable : règles, séparateurs, taille max, exemple. */
export function getImportFormat(): Promise<ImportFormatData> {
  return call(() => api.GET('/api/v1/imports/format/'))
}

/**
 * Crée un job d'import (202) : le fichier part en `multipart/form-data`,
 * `channel_mapping` est la JSON string `[{"column": …, "channel_id": …}]`.
 * Le traitement est asynchrone ; l'état se consulte via {@link getImportJob}.
 * Erreurs stables : `validation_error` (400), `mapping_mismatch`,
 * `unknown_channel`, `unsupported_data_type`, `forbidden` (403).
 */
export function createImport(input: CreateImportInput): Promise<ImportJobAccepted> {
  const form = new FormData()
  form.append('file', input.file)
  form.append('athlete_id', input.athleteId)
  if (input.deviceId) form.append('device_id', input.deviceId)
  if (input.setupId) form.append('setup_id', input.setupId)
  form.append('sample_rate', String(input.sampleRate))
  form.append('data_type', input.dataType)
  form.append('units', input.units)
  form.append(
    'channel_mapping',
    JSON.stringify(
      input.channelMapping.map((entry) => ({ column: entry.column, channel_id: entry.channelId })),
    ),
  )
  if (input.timestampBase) form.append('timestamp_base', input.timestampBase)

  // Le type généré décrit la FORME du corps (un champ par clé) ; le multipart
  // exige un `FormData` natif que `openapi-fetch` sérialise tel quel.
  const body = form as unknown as Schemas['ImportCreateRequest']
  return call(() => api.POST('/api/v1/imports/', { body }))
}

/** Détail d'un job (statut, stats, URL du rapport d'erreurs, séance créée). */
export function getImportJob(id: string): Promise<ImportJobData> {
  return call(() => api.GET('/api/v1/imports/{id}/', { params: { path: { id } } }))
}
