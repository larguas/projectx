import { api, ApiError, toApiError } from '@/api/client'
import type { components } from '@/api/schema'

type Schemas = components['schemas']

/** Séance en liste (références compactes, sans canaux ni annotations). */
export type SessionListRow = Schemas['SessionList']
/** Détail d'une séance (+ canaux, appareils, annotations, `editable`). */
export type SessionDetailData = Schemas['SessionDetail']
/** Canal de séance (muscle/côté figés, calibration gelée). */
export type SessionChannel = Schemas['SessionChannel']
/** Appareil de séance (rôle + décalage d'horloge). */
export type SessionDevice = Schemas['SessionDevice']
/** Annotation positionnée par `offset_ms` depuis le début d'acquisition. */
export type Annotation = Schemas['Annotation']

/** Journal d'une série validée pendant une séance guidée (réel + snapshot des cibles). */
export type SetLog = Schemas['SessionSetLog']
/** Plan résolu d'une séance guidée (cibles par série, pyramide replie, repos résolu). */
export type WorkoutPlan = Schemas['WorkoutPlan']
/** Ligne du plan résolu : exercice + séries (cibles ciblées + journal éventuel). */
export type PlanRow = Schemas['PlanRow']
/** Série du plan résolu : cibles résolues (pyramide replie, repos) + journal. */
export type PlanSet = Schemas['PlanSet']
/** Récapitulatif « déclaré vs fait » d'une séance guidée (conformité + totaux). */
export type WorkoutSummary = Schemas['WorkoutSummary']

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
  /** Nombre de résultats par page (le tableau de bord demande ≤ 50 en une seule page). */
  page_size?: number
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
 * Corps de création de séance, sous sa forme ergonomique pour le formulaire web :
 * `source`, `protocol_version` et `notes` sont omis par le dialogue — `createSession`
 * y renseigne les valeurs par défaut du backend (`pc`, `1`, chaîne vide) : l'application
 * web pilote l'acquisition relayée sur PC (source `pc`), jamais `mobile`.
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

/**
 * Validation d'une série (`SessionSetLogInputSerializer`) : position 1-based
 * dans le plan + réel — `actual_reps` OU `actual_seconds` (jamais les deux),
 * `actual_weight` (0 = poids du corps), `duration_seconds` (chrono série/tour
 * du lecteur guidé, HORS repos — mesuré entre le « Début » / la validation
 * précédente et le « Fin »), `rest_taken_seconds` (repos réellement pris
 * AVANT la série : du repos qui a suivi la validation précédente jusqu'au
 * « Début » de la série ou à sa « Fin du repos », pauses du minuteur exclues)
 * et `notes` optionnels. Les cibles sont figées côté backend au moment de la
 * validation (snapshot pyramide + repos résolu) : le client ne les renvoie
 * jamais.
 */
export interface SetLogInput {
  line_order: number
  set_number: number
  actual_reps?: number
  actual_seconds?: number
  actual_weight?: string
  duration_seconds?: number
  rest_taken_seconds?: number
  notes?: string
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

/**
 * Convertit une entrée de canal ergonomique en forme générée : le backend dote
 * `side`, `data_type` et `units` de valeurs par défaut (`na`, `emg_raw`, chaîne
 * vide) que le schéma OpenAPI marque comme requises.
 */
function toChannelInput(channel: SessionChannelInput): Schemas['SessionChannelInputRequest'] {
  return {
    device: channel.device,
    channel_id: channel.channel_id,
    muscle: channel.muscle,
    side: channel.side ?? 'na',
    data_type: channel.data_type ?? 'emg_raw',
    units: channel.units ?? '',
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
  const body: Schemas['SessionCreateRequest'] = {
    athlete: input.athlete,
    session_type: input.session_type,
    setup: input.setup,
    calibration_type: input.calibration_type,
    exercise: input.exercise,
    workout: input.workout,
    source: input.source ?? 'pc',
    protocol_version: input.protocol_version ?? 1,
    notes: input.notes ?? '',
    acquisition_config: input.acquisition_config,
    channels: input.channels?.map(toChannelInput),
  }
  return call(() => api.POST('/api/v1/sessions/', { body }))
}

/**
 * Met à jour `notes` / `acquisition_config` (pendant `created` seulement).
 * Erreurs stables : `forbidden` (403), `locked` (409 — la séance a démarré).
 */
export function updateSession(id: string, input: UpdateSessionInput): Promise<SessionDetailData> {
  return call(() => api.PATCH('/api/v1/sessions/{id}/', { params: { path: { id } }, body: input }))
}

/** Démarre une séance (`created` → `recording`). Erreur stable : `conflict` (409). */
export function startSession(id: string): Promise<SessionDetailData> {
  return call(() => api.POST('/api/v1/sessions/{id}/start/', { params: { path: { id } } }))
}

/** Pause de l'acquisition (`recording` inchangé) — commande relay attendue. Erreur stable : `conflict` (409). */
export function pauseSession(id: string): Promise<SessionDetailData> {
  return call(() => api.POST('/api/v1/sessions/{id}/pause/', { params: { path: { id } } }))
}

/** Reprise de l'acquisition en pause (`recording` inchangé). Erreur stable : `conflict` (409). */
export function resumeSession(id: string): Promise<SessionDetailData> {
  return call(() => api.POST('/api/v1/sessions/{id}/resume/', { params: { path: { id } } }))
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
): Promise<SessionChannel[]> {
  return call(() =>
    api.PUT('/api/v1/sessions/{id}/channels/', {
      params: { path: { id } },
      body: { channels: channels.map(toChannelInput) },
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
  const body: Schemas['AnnotationCreateRequest'] = {
    kind: input.kind,
    offset_ms: input.offset_ms,
    text: input.text ?? '',
    metadata: input.metadata,
  }
  return call(() =>
    api.POST('/api/v1/sessions/{id}/annotations/', { params: { path: { id: sessionId } }, body }),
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
      body: input,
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

/** Statistiques d'ingestion d'une séance (`GET /sessions/{id}/ingestion/`) : par flux, blocs reçus + séquences manquantes. */
export function getSessionIngestion(id: string): Promise<Schemas['IngestionStats']> {
  return call(() => api.GET('/api/v1/sessions/{id}/ingestion/', { params: { path: { id } } }))
}

/**
 * Plan résolu de la séance guidée (`GET /sessions/{id}/workout-plan/`) :
 * cibles PAR série (pyramide replie côté backend, repos par défaut 90 s
 * résolu) + journaux déjà validés. `workout` est `null` pour une séance sans
 * plan (suivi libre).
 */
export function getWorkoutPlan(id: string): Promise<WorkoutPlan> {
  return call(() => api.GET('/api/v1/sessions/{id}/workout-plan/', { params: { path: { id } } }))
}

/**
 * Valide une série pendant `recording` (201) : le backend fige les cibles en
 * snapshot et refuse la double validation (`duplicate_set_log`, 409).
 * Erreurs stables : `setlog_blocked` (409 — hors `recording`),
 * `plan_required` (409 — séance sans plan), `set_index_invalid` (409),
 * `duplicate_set_log` (409), `forbidden` (403), `validation` (400).
 */
export function createSetLog(sessionId: string, input: SetLogInput): Promise<SetLog> {
  const body: Schemas['SessionSetLogInputRequest'] = {
    line_order: input.line_order,
    set_number: input.set_number,
    actual_reps: input.actual_reps,
    actual_seconds: input.actual_seconds,
    actual_weight: input.actual_weight,
    duration_seconds: input.duration_seconds,
    rest_taken_seconds: input.rest_taken_seconds,
    notes: input.notes ?? '',
  }
  return call(() =>
    api.POST('/api/v1/sessions/{id}/set-logs/', {
      params: { path: { id: sessionId } },
      body,
    }),
  )
}

/**
 * Validation GROUPÉE de séries (201) : fin d'exercice ou fin de circuit, le
 * lecteur journalise tout le lot d'un coup (transaction tout-ou-rien côté
 * backend). `replace` remplace les journaux des positions données — le lecteur
 * l'active dès que l'étape porte déjà des séries validées (correction).
 * Erreurs stables : identiques à `createSetLog`.
 */
export function createSetLogBulk(
  sessionId: string,
  inputs: SetLogInput[],
  replace = false,
): Promise<SetLog[]> {
  const body: Schemas['SessionSetLogBulkInputRequest'] = {
    logs: inputs.map((input) => ({
      line_order: input.line_order,
      set_number: input.set_number,
      actual_reps: input.actual_reps,
      actual_seconds: input.actual_seconds,
      actual_weight: input.actual_weight,
      duration_seconds: input.duration_seconds,
      rest_taken_seconds: input.rest_taken_seconds,
      notes: input.notes ?? '',
    })),
    replace,
  }
  return call(() =>
    api.POST('/api/v1/sessions/{id}/set-logs/bulk/', {
      params: { path: { id: sessionId } },
      body,
    }),
  ).then((data) => data.logs)
}

/** Supprime un journal de série (204) — pendant `recording` seulement. */
export function deleteSetLog(sessionId: string, logId: string): Promise<void> {
  return callVoid(() =>
    api.DELETE('/api/v1/sessions/{id}/set-logs/{lid}/', {
      params: { path: { id: sessionId, lid: logId } },
    }),
  )
}

/**
 * Récapitulatif « déclaré vs fait » (`GET /sessions/{id}/workout-summary/`) :
 * séries du plan avec cibles, réel validé, conformité par métrique et totaux
 * — tout est calculé côté backend, l'interface affiche sans recalculer.
 */
export function getWorkoutSummary(id: string): Promise<WorkoutSummary> {
  return call(() => api.GET('/api/v1/sessions/{id}/workout-summary/', { params: { path: { id } } }))
}
