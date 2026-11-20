import { api, ApiError, toApiError } from '@/api/client'
import type { components } from '@/api/schema'

type Schemas = components['schemas']

/**
 * Séance en liste (références compactes, sans canaux ni annotations). Le schéma
 * généré omet le `null` sur `setup` / `exercise` / `workout`, alors que le
 * backend renvoie bien `null` quand la référence n'est pas déclarée (à corriger
 * côté backend) : on retype ici la forme réelle.
 */
export type SessionListRow = Omit<Schemas['SessionList'], 'setup' | 'exercise' | 'workout'> & {
  setup: Schemas['SessionsSetupReference'] | null
  exercise: Schemas['SessionsExerciseReference'] | null
  workout: Schemas['SessionsWorkoutReference'] | null
}
/** Détail d'une séance (+ canaux, appareils, annotations, `editable`). */
export type SessionDetailData = Omit<Schemas['SessionDetail'], 'setup' | 'exercise' | 'workout'> & {
  setup: Schemas['SessionsSetupReference'] | null
  exercise: Schemas['SessionsExerciseReference'] | null
  workout: Schemas['SessionsWorkoutReference'] | null
}
/** Canal de séance (muscle/côté figés, calibration gelée). */
export type SessionChannel = Schemas['SessionChannel']
/** Appareil de séance (rôle + décalage d'horloge). */
export type SessionDevice = Schemas['SessionDevice']
/** Annotation positionnée par `offset_ms` depuis le début d'acquisition. */
export type Annotation = Schemas['Annotation']

export type SessionStatus = Schemas['SessionStatusEnum']
export type SessionType = Schemas['SessionTypeEnum']
export type Source = Schemas['SourceEnum']
export type CalibrationType = Schemas['CalibrationTypeEnum']
export type AnnotationKind = Schemas['KindEnum']
export type DeviceRole = Schemas['SessionDeviceRoleEnum']
export type Side = Schemas['SideEnum']
export type DataType = Schemas['DataTypeEnum']

export type PaginatedSessionList = Schemas['PaginatedSessionListList']
export type PaginatedAnnotationList = Schemas['PaginatedAnnotationList']

/** Champ de tri serveur autorisé par `GET /sessions/`. */
export type SessionSortField =
  'created_at' | 'ended_at' | 'session_type' | 'source' | 'started_at' | 'status'

/** Sens du tri ; sans effet si `sort_by` est absent (les NULL restent en fin de liste). */
export type SessionSortOrder = 'asc' | 'desc'

/** Filtres de la liste (paramètres réels de `GET /sessions/`). */
export interface SessionListFilters {
  athlete?: string
  created_at_from?: string
  created_at_to?: string
  device?: string
  exercise?: string
  session_type?: SessionType
  /** `false` = « placement non déclaré ». */
  setup_declared?: boolean
  status?: SessionStatus
  /** Champ de tri ; sans lui, l'ordre par défaut du backend est conservé. */
  sort_by?: SessionSortField
  order?: SessionSortOrder
}

/**
 * Entrée de canal déclarable à la main (`SessionChannelInputSerializer`) :
 * sans setup, les canaux se posent manuellement ; avec setup, ils sont copiés
 * depuis le placement (la déclaration manuelle est refusée par le backend).
 */
export interface SessionChannelInput {
  device: string
  channel_id: number
  muscle: string
  side?: Side
  data_type?: DataType
  units?: string
}

/**
 * Corps de création de séance (`SessionCreateSerializer`). Le client généré
 * déclare `requestBody?: never` sur `POST /sessions/` (le schéma OpenAPI ne
 * porte pas le corps — à corriger côté backend) : on retype ici la forme réelle.
 */
export interface CreateSessionInput {
  athlete: string
  session_type: SessionType
  setup?: string | null
  /** Requis si `session_type = calibration` (`mvc` / `rest_baseline`). */
  calibration_type?: CalibrationType | null
  exercise?: string | null
  workout?: string | null
  source?: Source
  protocol_version?: number
  notes?: string
  acquisition_config?: Record<string, unknown>
  channels?: SessionChannelInput[]
}

/** Corps de mise à jour partielle (`SessionUpdateSerializer`) : `notes` / `acquisition_config`, pendant `created` seulement. */
export interface UpdateSessionInput {
  notes?: string
  acquisition_config?: Record<string, unknown>
}

/** Corps de création d'annotation (`AnnotationCreateSerializer`). */
export interface AnnotationInput {
  kind: AnnotationKind
  offset_ms: number
  text?: string
  metadata?: Record<string, unknown>
}

/** Corps de mise à jour partielle d'annotation (`AnnotationUpdateSerializer`). */
export interface AnnotationUpdateInput {
  kind?: AnnotationKind
  offset_ms?: number
  text?: string
  metadata?: Record<string, unknown>
}

type ApiResult<TData> = { data?: TData; error?: unknown; response: Response }

/** Appelle un endpoint et renvoie les données typées (même convention que `workoutApi`). */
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

/** Appelle un endpoint sans corps de réponse (204). */
async function callVoid(fn: () => Promise<ApiResult<unknown>>): Promise<void> {
  let result: ApiResult<unknown>
  try {
    result = await fn()
  } catch {
    throw ApiError.network()
  }
  if (!result.response.ok) {
    throw toApiError(result.response.status, result.error)
  }
}

/** Séances visibles (sélecteur backend) : liste paginée filtrable. */
export function listSessions(
  page = 1,
  filters?: SessionListFilters,
): Promise<PaginatedSessionList> {
  return call(() => api.GET('/api/v1/sessions/', { params: { query: { page, ...filters } } }))
}

/** Détail d'une séance visible (404 sinon — l'existence n'est pas révélée). */
export function getSession(id: string): Promise<SessionDetailData> {
  return call(() => api.GET('/api/v1/sessions/{id}/', { params: { path: { id } } }))
}

/**
 * Crée une séance (201) : `sessions:write` requis sur le sportif rattaché.
 * Une calibration exige `setup` ET `calibration_type` ; avec `setup`, les
 * canaux sont copiés du placement (`channels` manuelles refusées).
 * Erreurs stables : `validation` (400), `forbidden` (403).
 */
export function createSession(input: CreateSessionInput): Promise<SessionListRow> {
  return call(() => api.POST('/api/v1/sessions/', { body: input as never }))
}

/**
 * Met à jour `notes` / `acquisition_config` (pendant `created` seulement).
 * Erreurs stables : `forbidden` (403), `locked` (409 — la séance a démarré).
 */
export function updateSession(id: string, input: UpdateSessionInput): Promise<SessionDetailData> {
  return call(() =>
    api.PATCH('/api/v1/sessions/{id}/', { params: { path: { id } }, body: input as never }),
  )
}

/** Démarre une séance (`created` → `recording`). Erreur stable : `conflict` (409). */
export function startSession(id: string): Promise<SessionDetailData> {
  return call(() => api.POST('/api/v1/sessions/{id}/start/', { params: { path: { id } } }))
}

/** Termine une séance (`recording` → `completed`). Erreur stable : `conflict` (409). */
export function completeSession(id: string): Promise<SessionDetailData> {
  return call(() => api.POST('/api/v1/sessions/{id}/complete/', { params: { path: { id } } }))
}

/** Annule une séance (`created`/`recording` → `cancelled`). Erreur stable : `conflict` (409). */
export function cancelSession(id: string): Promise<SessionDetailData> {
  return call(() => api.POST('/api/v1/sessions/{id}/cancel/', { params: { path: { id } } }))
}

/**
 * Remplace INTÉGRALEMENT les canaux d'une séance (pendant `created` seulement) ;
 * les appareils sont re-dérivés des canaux. Erreurs stables : `validation` (400),
 * `forbidden` (403), `locked` (409).
 */
export function replaceSessionChannels(
  id: string,
  channels: SessionChannelInput[],
): Promise<unknown> {
  return call(() =>
    api.PUT('/api/v1/sessions/{id}/channels/', {
      params: { path: { id } },
      // Le schéma généré marque `side` / `data_type` / `units` comme requis,
      // alors que le sérialiseur du backend les dote de valeurs par défaut :
      // on accepte la forme optionnelle (celle réellement envoyée).
      body: { channels } as never,
    }),
  )
}

/** Annotations d'une séance : liste paginée triée par `offset_ms`. */
export function listAnnotations(sessionId: string, page = 1): Promise<PaginatedAnnotationList> {
  return call(() =>
    api.GET('/api/v1/sessions/{id}/annotations/', {
      params: { path: { id: sessionId }, query: { page } },
    }),
  )
}

/**
 * Crée une annotation : autorisée pendant `recording` et après `completed`,
 * jamais sur une séance `cancelled`. Erreurs stables : `validation` (400),
 * `forbidden` (403 — pas de `sessions:write`), `conflict` (409).
 */
export function createAnnotation(sessionId: string, input: AnnotationInput): Promise<Annotation> {
  return call(() =>
    api.POST('/api/v1/sessions/{id}/annotations/', {
      params: { path: { id: sessionId } },
      body: input as never,
    }),
  )
}

/** Met à jour une annotation (`kind`, `offset_ms`, `text`, `metadata`). */
export function updateAnnotation(
  sessionId: string,
  annotationId: string,
  input: AnnotationUpdateInput,
): Promise<Annotation> {
  return call(() =>
    api.PATCH('/api/v1/sessions/{id}/annotations/{aid}/', {
      params: { path: { id: sessionId, aid: annotationId } },
      body: input as never,
    }),
  )
}

/** Supprime une annotation (204). */
export function deleteAnnotation(sessionId: string, annotationId: string): Promise<void> {
  return callVoid(() =>
    api.DELETE('/api/v1/sessions/{id}/annotations/{aid}/', {
      params: { path: { id: sessionId, aid: annotationId } },
    }),
  )
}

/**
 * Placement de la dernière séance d'un sportif (proposition « même placement
 * que la dernière fois ? ») ; `setup` est `null` si rien à proposer.
 */
export function getSuggestedSetup(
  athleteId: string,
): Promise<{ setup: Schemas['SessionsSetupReference'] | null }> {
  return call(() =>
    api.GET('/api/v1/athletes/{athlete_pk}/sessions/suggested-setup/', {
      params: { path: { athlete_pk: athleteId } },
    }),
  )
}
