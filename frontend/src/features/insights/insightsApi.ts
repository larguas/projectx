/**
 * F15 — Client des endpoints d'analyses avancées (feature 12 backend).
 *
 * - `GET /sessions/{id}/insights/` : cinq insights structurés TOUJOURS présents
 *   (ordre fixe muscle → movement → fatigue → balance → progress), chacun avec
 *   sa suffisance de données et ses caveats stables. Erreurs : 409
 *   `session_not_completed`, 404 `no_run` / séance inconnue ou non lisible.
 * - `GET /assistant/` : statut de l'assistant structuré — 404 quand la
 *   fonctionnalité est absente (flag désactivé), jamais « désactivée ».
 * - `POST /assistant/query/` : réponse structurée par intention, jamais de
 *   texte libre. Refus médical testé AVANT la classification (`refusal.code =
 *   "medical"`, `answer = null`).
 *
 * Écart assumé (décision backend) : le champ `data` d'un insight et `answer`
 * de l'assistant sont `{ [key: string]: unknown }` dans le schéma généré (pas
 * de OneOfSerializer en drf-spectacular 0.30). Les interfaces locales étroites
 * ci-dessous + guards de type sont les SEULS types API manuels de la feature ;
 * les formes exactes sont documentées dans `backend/docs/12-ai-engine.md`.
 */

import { api, ApiError, toApiError } from '@/api/client'
import type { components } from '@/api/schema'

type SessionInsights = components['schemas']['SessionInsights']
type Insight = components['schemas']['Insight']
type AssistantStatus = components['schemas']['AssistantStatus']
type AssistantQueryResponse = components['schemas']['AssistantQueryResponse']
type AthleteBalance = components['schemas']['AthleteBalance']

// --- Formes locales étroites des `data` d'insights (cf. docs/12-ai-engine.md) --

/** Canal du top 3 par RMS moyen (`muscle_code`/`side` nuls si canal non déclaré). */
export interface InsightMuscleChannel {
  channel_id: number
  muscle_code: string | null
  side: string | null
  mean_rms: number | null
  /** Part de la somme du top 3 (1 décimale). */
  share_pct: number | null
}

export interface InsightMuscleData {
  channels: InsightMuscleChannel[]
}

/** Valeurs `null` quand l'insight est insuffisant. */
export interface InsightMovementData {
  repetition_count: number | null
  angular_speed_mean: number | null
  accel_norm_mean: number | null
  duration_s: number | null
}

/** Dérive de la fréquence médiane : indicateur INDIRECT, jamais une mesure. */
export type FatigueDirection = 'increase' | 'decrease' | 'stable'

export interface InsightFatigueData {
  drift_pct: number | null
  direction: FatigueDirection | null
  windows_used: number | null
}

/** Paire gauche/droite d'un muscle du placement déclaré. */
export interface InsightBalancePair {
  muscle_code: string | null
  left: number | null
  right: number | null
  /** Écart relatif au côté le plus élevé ; `null` si la paire n'est pas comparable. */
  diff_pct: number | null
}

export interface InsightBalanceData {
  pairs: InsightBalancePair[]
  /** `false` → aucune différence chiffrée ne doit être présentée (AGENTS.md). */
  comparable: boolean
}

/** Niveaux de comparabilité (mêmes identifiants que la feature 09). */
export type ProgressLevel = 'identical' | 'equivalent' | 'approximate' | 'different' | 'unknown'

export interface InsightProgressData {
  previous_session_id: string | null
  level: ProgressLevel | null
  reasons: string[]
}

// --- Guards de type (runtime) pour les `data` ------------------------------------

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value)
}

function isNullableNumber(value: unknown): value is number | null {
  return value === null || isFiniteNumber(value)
}

/** `muscle` : top 3 canaux par RMS moyen. */
export function isInsightMuscleData(data: unknown): data is InsightMuscleData {
  if (!isRecord(data) || !Array.isArray(data.channels)) return false
  return (data.channels as unknown[]).every((channel) => {
    if (!isRecord(channel)) return false
    return (
      (typeof channel.channel_id === 'number' || typeof channel.channel_id === 'string') &&
      (channel.muscle_code === null || typeof channel.muscle_code === 'string') &&
      (channel.side === null || typeof channel.side === 'string') &&
      isNullableNumber(channel.mean_rms) &&
      isNullableNumber(channel.share_pct)
    )
  })
}

/** `movement` : quatre valeurs numériques ou `null`. */
export function isInsightMovementData(data: unknown): data is InsightMovementData {
  if (!isRecord(data)) return false
  return (
    isNullableNumber(data.repetition_count) &&
    isNullableNumber(data.angular_speed_mean) &&
    isNullableNumber(data.accel_norm_mean) &&
    isNullableNumber(data.duration_s)
  )
}

/** `fatigue` : dérive + direction (`increase`/`decrease`/`stable`) + fenêtres. */
export function isInsightFatigueData(data: unknown): data is InsightFatigueData {
  if (!isRecord(data)) return false
  const direction = data.direction
  return (
    isNullableNumber(data.drift_pct) &&
    (direction === null ||
      direction === 'increase' ||
      direction === 'decrease' ||
      direction === 'stable') &&
    isNullableNumber(data.windows_used)
  )
}

/** `balance` : paires G/D + `comparable` (jamais d'écart chiffré si faux). */
export function isInsightBalanceData(data: unknown): data is InsightBalanceData {
  if (!isRecord(data) || !Array.isArray(data.pairs) || typeof data.comparable !== 'boolean')
    return false
  return (data.pairs as unknown[]).every((pair) => {
    if (!isRecord(pair)) return false
    return (
      (pair.muscle_code === null || typeof pair.muscle_code === 'string') &&
      isNullableNumber(pair.left) &&
      isNullableNumber(pair.right) &&
      isNullableNumber(pair.diff_pct)
    )
  })
}

/** `progress` : séance précédente + niveau de comparabilité + raisons. */
export function isInsightProgressData(data: unknown): data is InsightProgressData {
  if (!isRecord(data) || !Array.isArray(data.reasons)) return false
  const level = data.level
  const previous = data.previous_session_id
  return (
    (previous === null || typeof previous === 'string') &&
    (level === null ||
      level === 'identical' ||
      level === 'equivalent' ||
      level === 'approximate' ||
      level === 'different' ||
      level === 'unknown') &&
    (data.reasons as unknown[]).every((reason) => typeof reason === 'string')
  )
}

// --- Formes locales étroites des `answer` de l'assistant --------------------------

/** `activity_evolution` (contexte sportif/période) : résumé de la progression rms. */
export interface AssistantActivityEvolution {
  metric: string
  points_count: number
  first_value: number | null
  last_value: number | null
  delta_pct: number | null
}

/** `muscle_load` (contexte sportif/période) : agrégat par muscle de la fenêtre. */
export interface AssistantMuscleLoadPeriod {
  metric: string
  muscles: Array<{ muscle_code: string | null; value: number }>
}

/** `general` sans contexte : insights de la dernière séance analysée. */
export interface AssistantGeneralAnswer {
  session_id: string
  run_id: string
  insights: Insight[]
}

export function isAssistantActivityEvolution(data: unknown): data is AssistantActivityEvolution {
  if (!isRecord(data) || typeof data.metric !== 'string') return false
  return (
    typeof data.points_count === 'number' &&
    isNullableNumber(data.first_value) &&
    isNullableNumber(data.last_value) &&
    isNullableNumber(data.delta_pct)
  )
}

export function isAssistantMuscleLoadPeriod(data: unknown): data is AssistantMuscleLoadPeriod {
  if (!isRecord(data) || typeof data.metric !== 'string' || !Array.isArray(data.muscles))
    return false
  return (data.muscles as unknown[]).every((muscle) => {
    if (!isRecord(muscle)) return false
    return (
      (muscle.muscle_code === null || typeof muscle.muscle_code === 'string') &&
      isFiniteNumber(muscle.value)
    )
  })
}

export function isAssistantGeneralAnswer(data: unknown): data is AssistantGeneralAnswer {
  if (!isRecord(data)) return false
  return (
    typeof data.session_id === 'string' &&
    typeof data.run_id === 'string' &&
    Array.isArray(data.insights)
  )
}

/** Équilibre G/D en contexte période : même payload que `GET /athletes/{id}/balance/`. */
export type AssistantBalancePeriod = AthleteBalance

export function isAssistantBalanceData(data: unknown): data is AssistantBalancePeriod {
  if (!isRecord(data) || typeof data.metric !== 'string' || !Array.isArray(data.muscles))
    return false
  return (data.muscles as unknown[]).every(
    (muscle) => isRecord(muscle) && typeof muscle.code === 'string',
  )
}

// --- Requête -----------------------------------------------------------------------

/** Corps de `POST /assistant/query/` (ids amis ; converti au schéma généré). */
export interface AskAssistantInput {
  /** UUID du profil sportif interrogé (athlète actif, ou athlète de la séance). */
  athleteId: string
  /** Question littérale (1 à 500 caractères). */
  question: string
  /** Contexte séance — mutuellement exclusif avec `period` (400 sinon). */
  sessionId?: string
  /** Contexte période : bornes ISO (`YYYY-MM-DD`) ; omises → 30 derniers jours. */
  period?: { from?: string; to?: string }
}

type ApiResult<TData> = { data?: TData; error?: unknown; response: Response }

/** Appelle un endpoint et renvoie les données typées (même convention que `athleteApi`). */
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

/**
 * Insights structurés d'une séance (feature 12). Run affiché : le plus récent
 * épinglé, sinon le plus récent réussi (même règle que `/analytics/`).
 * Erreurs stables : `session_not_completed` (409), `no_run` / inconnu (404).
 */
export function getInsights(sessionId: string): Promise<SessionInsights> {
  return call(() =>
    api.GET('/api/v1/sessions/{id}/insights/', { params: { path: { id: sessionId } } }),
  )
}

/**
 * Statut de l'assistant structuré (feature 12). 404 = fonctionnalité ABSENTE
 * (flag `AI_ASSISTANT_ENABLED` désactivé) : le frontend ne doit alors afficher
 * rien du tout, ni placeholder ni erreur.
 */
export function getAssistantStatus(): Promise<AssistantStatus> {
  return call(() => api.GET('/api/v1/assistant/', {}))
}

/**
 * Question à l'assistant structuré (feature 12). Mutation : pas de cache serveur
 * à maintenir, la conversation vit en mémoire de page uniquement. Refus médical
 * (`refusal.code = "medical"`) et hors périmètre (`intent = "unsupported"`)
 * arrivent en réponses 200 avec `answer = null`.
 */
export function askAssistant(input: AskAssistantInput): Promise<AssistantQueryResponse> {
  const body: components['schemas']['AssistantQueryRequestRequest'] = {
    athlete_id: input.athleteId,
    question: input.question,
    ...(input.sessionId !== undefined ? { session_id: input.sessionId } : {}),
    ...(input.period !== undefined ? { period: input.period } : {}),
  }
  return call(() => api.POST('/api/v1/assistant/query/', { body }))
}

export type { SessionInsights, Insight, AssistantStatus, AssistantQueryResponse }
