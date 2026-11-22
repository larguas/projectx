/**
 * F13 — Hooks TanStack Query du tableau de bord.
 *
 * Données issues des endpoints existants : liste des séances (≤ 50 en une
 * seule page) + run « courant » par séance terminée (404 `no_run` → `null`).
 * L'agrégation côté client reste limitée à ce petit volume (périmètre F13) ;
 * au-delà, un endpoint de synthèse est nécessaire (voir index, « À corriger
 * côté backend »). Les runs partagent la clé `analytics.current` de F11.
 */

import { useMemo } from 'react'
import { useQueries, useQuery } from '@tanstack/react-query'

import { ApiError } from '@/api/client'
import { queryKeys } from '@/api/queryKeys'
import { listClients } from '@/features/account-settings/accountApi'
import { getCurrentRun } from '@/features/analytics/analyticsApi'
import type { SessionAnalytics } from '@/features/analytics/types'
import { findOwnProfile } from '@/features/athletes/athleteApi'
import { useAuthorizedAthletes } from '@/features/athletes/useAuthorizedAthletes'
import { listDevices } from '@/features/devices/deviceApi'
import {
  listSessions,
  type SessionListFilters,
  type SessionListRow,
} from '@/features/sessions/sessionApi'
import { useActiveAthleteStore } from '@/stores/activeAthleteStore'

import type { OnboardingSignals } from './types'

/** Nombre maximal de séances agrégées côté client (périmètre F13 : ≤ 50). */
export const DASHBOARD_SESSION_LIMIT = 50

/**
 * ID du profil consulté : l'athlète actif, ou le propre profil si aucun n'est
 * sélectionné (`null` dans le store). `null` aussi quand aucun profil visible
 * n'existe (compte neuf) — les requêtes qui en dépendent sont désactivées.
 */
export function useActiveAthleteId(): string | null {
  const activeAthleteId = useActiveAthleteStore((state) => state.activeAthleteId)
  const { data: athletes } = useAuthorizedAthletes()
  if (activeAthleteId !== null) return activeAthleteId
  return findOwnProfile(athletes ?? [])?.id ?? null
}

/** Séances de l'athlète consulté, plus récentes d'abord (une seule page ≤ 50). */
export function useDashboardSessions() {
  const athleteId = useActiveAthleteId()
  const filters: SessionListFilters | undefined =
    athleteId !== null
      ? {
          athlete: athleteId,
          page_size: DASHBOARD_SESSION_LIMIT,
          sort_by: 'created_at',
          order: 'desc',
        }
      : undefined
  return useQuery({
    queryKey: queryKeys.dashboard.sessions(athleteId),
    queryFn: () => listSessions(1, filters),
    enabled: athleteId !== null,
  })
}

/**
 * Run « courant » de chaque séance TERMINÉE (requêtes parallèles) ; une séance
 * sans run réussi (404 `no_run`) vaut `null` — ce n'est pas une erreur. Les
 * séances dont la requête est en attente sont absentes de `runs`.
 */
export function useDashboardRuns(sessions: readonly SessionListRow[]) {
  const completedSessions = useMemo(
    () => sessions.filter((session) => session.status === 'completed'),
    [sessions],
  )
  const queries = useQueries({
    queries: completedSessions.map((session) => ({
      queryKey: queryKeys.analytics.current(session.id),
      queryFn: async (): Promise<SessionAnalytics | null> => {
        try {
          return await getCurrentRun(session.id)
        } catch (error) {
          if (error instanceof ApiError && error.status === 404 && error.code === 'no_run') {
            return null
          }
          throw error
        }
      },
    })),
  })
  const runs = new Map<string, SessionAnalytics | null>()
  completedSessions.forEach((session, index) => {
    const query = queries[index]
    if (query !== undefined && query.data !== undefined) runs.set(session.id, query.data)
  })
  return { runs, isPending: queries.some((query) => query.isPending) }
}

/**
 * Signaux d'onboarding dérivés de l'état réel du serveur : propre profil,
 * capteur visible, module PC autorisé, première séance terminée (athlète
 * consulté). Jamais d'état local arbitraire.
 */
export function useOnboardingSignals() {
  const athleteId = useActiveAthleteId()
  const athletesQuery = useAuthorizedAthletes()
  const devicesQuery = useQuery({
    queryKey: queryKeys.devices.list(1),
    queryFn: () => listDevices(1),
  })
  const clientsQuery = useQuery({
    queryKey: queryKeys.clients.list(1),
    queryFn: () => listClients(1),
  })
  const sessionsQuery = useDashboardSessions()

  const signals: OnboardingSignals = {
    hasOwnProfile: findOwnProfile(athletesQuery.data ?? []) !== undefined,
    hasDevice: (devicesQuery.data?.results.length ?? 0) > 0,
    hasPcClient: (clientsQuery.data?.results ?? []).some(
      (client) => client.client_type === 'pc_agent',
    ),
    hasFirstSession: (sessionsQuery.data?.results ?? []).some(
      (session) => session.status === 'completed',
    ),
  }
  return {
    signals,
    // Compte neuf : la requête de séances est désactivée (aucun profil visible) et
    // resterait « pending » indéfiniment — elle ne doit pas bloquer la checklist.
    isPending:
      athletesQuery.isPending ||
      devicesQuery.isPending ||
      clientsQuery.isPending ||
      (athleteId !== null && sessionsQuery.isPending),
  }
}
