/**
 * F13 — Agrégations pures du tableau de bord.
 *
 * Fonctions sans effet ni i18n (les dates restent ISO, le formatage vit au
 * niveau affichage) : testables unitairement, réutilisables par les hooks.
 * Seules des valeurs fournies par le backend sont lues ou moyennées — aucun
 * indicateur n’est recalculé (décision d’architecture n°6).
 */

import { METRIC_ID_BY_BACKEND } from '@/features/analytics/mapping'
import type { MetricId, SessionAnalytics } from '@/features/analytics/types'
import type { SessionListRow } from '@/features/sessions/sessionApi'

import { PERIOD_DAYS } from './types'
import type {
  DashboardPeriod,
  DashboardStats,
  OnboardingSignals,
  OnboardingState,
  OnboardingStepId,
  RunsBySessionId,
  TrendPoint,
} from './types'

const DAY_MS = 86_400_000

function parseDate(value: string): Date | null {
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? null : date
}

/** `created_at` en millisecondes (`null` si absent ou invalide). */
function createdAtMs(session: SessionListRow): number | null {
  const date = parseDate(session.created_at)
  return date === null ? null : date.getTime()
}

/** Durée d’une séance en secondes (`null` si début/fin absents, invalides ou négatifs). */
function durationS(session: SessionListRow): number | null {
  if (!session.started_at || !session.ended_at) return null
  const start = parseDate(session.started_at)
  const end = parseDate(session.ended_at)
  if (start === null || end === null) return null
  const seconds = (end.getTime() - start.getTime()) / 1000
  return Number.isFinite(seconds) && seconds >= 0 ? seconds : null
}

/** Séance à examiner : échouée ou avec au moins un avertissement backend. */
export function isAttentionSession(session: SessionListRow): boolean {
  return session.status === 'failed' || session.warnings.length > 0
}

/** Séances à examiner, plus récentes d’abord (tri par `created_at`). */
export function attentionSessions(sessions: readonly SessionListRow[]): SessionListRow[] {
  return sessions
    .filter(isAttentionSession)
    .sort((a, b) => (createdAtMs(b) ?? 0) - (createdAtMs(a) ?? 0))
}

/** Statistiques du tableau de bord agrégées depuis les lignes de liste. */
export function computeDashboardStats(
  sessions: readonly SessionListRow[],
  now: Date,
): DashboardStats {
  const weekSince = now.getTime() - PERIOD_DAYS.week * DAY_MS
  const monthSince = now.getTime() - PERIOD_DAYS.month * DAY_MS

  let weekCount = 0
  let monthCount = 0
  let totalDurationS: number | null = null
  let lastSession: SessionListRow | null = null
  let attentionCount = 0

  for (const session of sessions) {
    const createdMs = createdAtMs(session)
    if (createdMs !== null) {
      if (createdMs >= weekSince) weekCount += 1
      if (createdMs >= monthSince) monthCount += 1
    }
    const duration = durationS(session)
    if (duration !== null) totalDurationS = (totalDurationS ?? 0) + duration
    if (lastSession === null || (createdMs ?? 0) > (createdAtMs(lastSession) ?? 0)) {
      lastSession = session
    }
    if (isAttentionSession(session)) attentionCount += 1
  }

  return { weekCount, monthCount, totalDurationS, lastSession, attentionCount }
}

/**
 * Moyenne d’un indicateur de portée `window` sur les canaux d’un run : seules
 * les valeurs backend finies sont comptées. `null` si aucune valeur calculable.
 */
export function meanWindowMetric(run: SessionAnalytics, metricId: MetricId): number | null {
  let sum = 0
  let count = 0
  for (const result of run.results ?? []) {
    if (result.scope !== 'window') continue
    if (result.channel_id === null || result.channel_id === undefined) continue
    if (METRIC_ID_BY_BACKEND[result.metric] !== metricId) continue
    const value =
      typeof result.value === 'number' && Number.isFinite(result.value) ? result.value : null
    if (value === null) continue
    sum += value
    count += 1
  }
  return count > 0 ? sum / count : null
}

/**
 * Série de tendance : un point par séance TERMINÉE et ANALYSÉE de la fenêtre,
 * dans l’ordre chronologique. Les séances sans run réussi (ou sans valeur pour
 * l’indicateur) n’apparaissent pas — le graphique reste honnête sur les points
 * réellement fournis par le backend.
 */
export function buildTrendSeries(
  sessions: readonly SessionListRow[],
  runs: RunsBySessionId,
  metricId: MetricId,
  period: DashboardPeriod,
  now: Date,
): TrendPoint[] {
  const since = now.getTime() - PERIOD_DAYS[period] * DAY_MS

  return sessions
    .filter((session) => session.status === 'completed')
    .map((session) => ({ session, createdMs: createdAtMs(session) ?? Number.NEGATIVE_INFINITY }))
    .filter(({ createdMs }) => createdMs >= since)
    .sort((a, b) => a.createdMs - b.createdMs)
    .flatMap(({ session }): TrendPoint[] => {
      const run = runs.get(session.id)
      if (run === null || run === undefined) return []
      const value = meanWindowMetric(run, metricId)
      return value === null ? [] : [{ sessionId: session.id, date: session.created_at, value }]
    })
}

/**
 * Codes de réserves (backend) des séances terminées de la fenêtre — unis,
 * pour afficher les conditions de comparabilité sous le graphique. Les
 * séances sans run réussi n'apportent pas de réserves (pas de run).
 */
export function trendCaveatCodes(
  sessions: readonly SessionListRow[],
  runs: RunsBySessionId,
  period: DashboardPeriod,
  now: Date,
): string[] {
  const since = now.getTime() - PERIOD_DAYS[period] * DAY_MS
  const codes = new Set<string>()
  for (const session of sessions) {
    if (session.status !== 'completed') continue
    const createdMs = createdAtMs(session)
    if (createdMs === null || createdMs < since) continue
    const run = runs.get(session.id)
    if (run === null || run === undefined) continue
    for (const code of run.caveats ?? []) codes.add(code)
  }
  return [...codes]
}

/** Ordre des étapes de la checklist (parcours de démarrage). */
const ONBOARDING_STEP_ORDER: readonly OnboardingStepId[] = [
  'profile',
  'device',
  'pcClient',
  'firstSession',
]

/** Checklist dérivée de l’état réel : chaque étape est cochée par une donnée serveur. */
export function deriveOnboarding(signals: OnboardingSignals): OnboardingState {
  const doneByStep: Record<OnboardingStepId, boolean> = {
    profile: signals.hasOwnProfile,
    device: signals.hasDevice,
    pcClient: signals.hasPcClient,
    firstSession: signals.hasFirstSession,
  }
  const steps = ONBOARDING_STEP_ORDER.map((id) => ({ id, done: doneByStep[id] }))
  return { steps, allDone: steps.every((step) => step.done) }
}
