/**
 * F14 — Hooks TanStack Query de comparaison, progression et équilibre G/D.
 *
 * Les données viennent exclusivement des endpoints backend (features 09 et 12) :
 * comparabilité, points de progression, moyennes G/D et conditions de mesure.
 * L'affinage vers le modèle d'affichage se fait dans `mapping.ts` (jamais de
 * recalculation côté interface).
 */

import { useQuery } from '@tanstack/react-query'

import { ApiError } from '@/api/client'
import { queryKeys } from '@/api/queryKeys'
import type { components } from '@/api/schema'
import { getCurrentRun } from '@/features/analytics/analyticsApi'
import { listExercises } from '@/features/exercises/exerciseApi'
import { getSession, listSessions } from '@/features/sessions/sessionApi'
import { useActiveAthleteId } from '@/features/dashboard/hooks'

import { getBalance, getComparability, getProgress } from './comparisonApi'
import type { BalanceQuery, ProgressQuery } from './comparisonApi'
import { toComparabilityView } from './mapping'

type SessionListRow = components['schemas']['SessionList']

/** Options du sélecteur de séances (liste compacte pour les selects A/B). */
export interface ComparisonSessionOption {
  id: string
  /** Libellé d'affichage : date de début + exercice éventuel. */
  label: string
  startedAt: string | null
  exerciseName: string | null
  setupName: string | null
}

/** Séances terminées de l'athlète consulté (les seules pouvant porter une analyse). */
export function useComparisonSessions(athleteId: string | null) {
  return useQuery({
    queryKey: queryKeys.comparison.sessions(athleteId),
    queryFn: () =>
      listSessions(1, { athlete: athleteId ?? '', status: 'completed', page_size: 50 }),
    enabled: athleteId !== null,
  })
}

/** Séances terminées remappées en options de sélecteur (plus récentes d'abord). */
export function toSessionOptions(sessions: readonly SessionListRow[]): ComparisonSessionOption[] {
  return [...sessions]
    .sort(
      (a, b) => Date.parse(b.started_at ?? b.created_at) - Date.parse(a.started_at ?? a.created_at),
    )
    .map((session) => ({
      id: session.id,
      label: formatSessionLabel(session),
      startedAt: session.started_at,
      exerciseName: session.exercise?.name ?? null,
      setupName: session.setup?.name ?? null,
    }))
}

function formatSessionLabel(session: SessionListRow): string {
  const date = session.started_at ?? session.created_at
  const day = new Intl.DateTimeFormat('fr-FR', { day: '2-digit', month: 'short' }).format(
    new Date(date),
  )
  return session.exercise?.name ? `${day} — ${session.exercise.name}` : day
}

/**
 * Options du filtre « exercice » de la progression (F14) : bibliothèque non
 * archivée, même requête que les filtres de liste des séances (F10) — même clé
 * de cache, pas de seconde requête.
 */
export function useExerciseOptions() {
  return useQuery({
    queryKey: queryKeys.exercises.list(1, { is_archived: false }),
    queryFn: () => listExercises(1, { is_archived: false }),
  })
}

/**
 * Comparabilité de deux séances (feature 09) + vue affinée. Désactivé tant que
 * les deux identifiants ne sont pas choisis ; `a === b` est refusé par le
 * backend (400 `invalid_criteria`).
 */
export function useComparability(
  athleteId: string | null,
  sessionA: string | null,
  sessionB: string | null,
) {
  const id = athleteId ?? ''
  const a = sessionA ?? ''
  const b = sessionB ?? ''
  const query = useQuery({
    queryKey: queryKeys.comparison.comparability(athleteId, sessionA, sessionB),
    queryFn: () => getComparability(id, a, b),
    enabled: athleteId !== null && sessionA !== null && sessionB !== null && sessionA !== sessionB,
  })
  const view = query.data ? toComparabilityView(query.data) : undefined
  return { ...query, view }
}

/**
 * Run courant d'une séance (feature 09) pour les indicateurs côte à côte.
 * `noRun` : la séance n'a aucun run réussi (404 code stable) — état vide honnête,
 * pas une erreur.
 */
export function useSessionRun(sessionId: string | null) {
  const query = useQuery({
    queryKey: queryKeys.analytics.current(sessionId ?? '', undefined),
    queryFn: () => getCurrentRun(sessionId ?? ''),
    enabled: sessionId !== null,
  })
  // `no_run` (404 code stable) : la séance n'a pas de run réussi — état vide
  // honnête, pas une erreur (même convention que l'onglet Analyse, F11).
  const noRun = query.isError && query.error instanceof ApiError && query.error.code === 'no_run'
  return { ...query, noRun, run: query.data }
}

/** Détail d'une séance (F10) — canaux muscle/côté pour les libellés des indicateurs côte à côte. */
export function useComparisonSessionDetail(sessionId: string | null) {
  return useQuery({
    queryKey: queryKeys.sessions.detail(sessionId ?? ''),
    queryFn: () => getSession(sessionId ?? ''),
    enabled: sessionId !== null,
  })
}

/** Progression d'un indicateur (feature 12). Bornes de période incluses dans la clé. */
export function useProgress(athleteId: string | null, filters?: ProgressQuery) {
  const id = athleteId ?? ''
  return useQuery({
    queryKey: queryKeys.comparison.progress(athleteId, filters),
    queryFn: () => getProgress(id, filters),
    enabled: athleteId !== null,
  })
}

/** Équilibre G/D (feature 12) : moyennes par muscle + conditions de mesure. */
export function useBalance(athleteId: string | null, filters?: BalanceQuery) {
  const id = athleteId ?? ''
  return useQuery({
    queryKey: queryKeys.comparison.balance(athleteId, filters),
    queryFn: () => getBalance(id, filters),
    enabled: athleteId !== null,
  })
}

/** ID de l'athlète consulté (réutilise la règle du tableau de bord — F13). */
export function useComparisonAthleteId(): string | null {
  return useActiveAthleteId()
}
