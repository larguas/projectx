/**
 * F13 — Hooks TanStack Query du tableau de bord.
 *
 * Les agrégations viennent de l'endpoint de synthèse
 * (`GET /athletes/{id}/summary/`), calculées côté serveur : compteurs des
 * fenêtres glissantes 7/30/90 jours, durée cumulée, dernière séance, séances à
 * examiner et tendance par séance terminée pour l'indicateur demandé. La liste
 * des dernières séances (une seule page courte) reste servie par
 * `GET /sessions/` pour la section compacte.
 */

import { useQuery } from '@tanstack/react-query'

import { queryKeys } from '@/api/queryKeys'
import { listClients } from '@/features/account-settings/accountApi'
import { BACKEND_METRIC_ID_BY_ID } from '@/features/analytics/mapping'
import type { MetricId } from '@/features/analytics/types'
import { findOwnProfile, getAthleteSummary } from '@/features/athletes/athleteApi'
import { useAuthorizedAthletes } from '@/features/athletes/useAuthorizedAthletes'
import type { BodyWeightProgress } from '@/features/body-weight/bodyWeightApi'
import { useBodyWeightProgress } from '@/features/body-weight/hooks'
import { listDevices } from '@/features/devices/deviceApi'
import { listSessions } from '@/features/sessions/sessionApi'
import { useActiveAthleteStore } from '@/stores/activeAthleteStore'

import type { DashboardPeriod, OnboardingSignals } from './types'

/** Nombre de lignes de la liste compacte « Dernières séances » (une seule page). */
export const DASHBOARD_RECENT_SESSIONS = 5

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

/**
 * Synthèse de l'athlète consulté (`GET /athletes/{id}/summary/`). Les blocs
 * `sessions` et `muscles` sont indépendants de la période et de l'indicateur
 * (fenêtres glissantes 7/30/90 jours ; fenêtre fixe 30 j) ; seul le bloc
 * `trend` varie avec ces deux paramètres et avec la zone ciblée. Désactivée
 * sans profil visible (compte neuf).
 */
export function useAthleteSummary(
  athleteId: string | null,
  period: DashboardPeriod = 'month',
  metric: MetricId = 'rms',
  zone?: string | null,
) {
  // `enabled` garantit que `athleteId` est non nul quand `queryFn` s'exécute.
  const id = athleteId ?? ''
  return useQuery({
    queryKey: queryKeys.dashboard.summary(athleteId, period, metric, zone),
    queryFn: () =>
      getAthleteSummary(id, {
        period,
        metric: BACKEND_METRIC_ID_BY_ID[metric],
        ...(zone ? { zone } : {}),
      }),
    enabled: athleteId !== null,
  })
}

/** Dernières séances de l'athlète consulté (liste compacte, plus récentes d'abord). */
export function useDashboardRecentSessions() {
  const athleteId = useActiveAthleteId()
  const filters =
    athleteId !== null
      ? {
          athlete: athleteId,
          page_size: DASHBOARD_RECENT_SESSIONS,
          sort_by: 'created_at' as const,
          order: 'desc' as const,
        }
      : undefined
  return useQuery({
    queryKey: queryKeys.dashboard.sessions(athleteId),
    queryFn: () => listSessions(1, filters),
    enabled: athleteId !== null,
  })
}

/** État de chargement d'une carte du tableau de bord (motif `DashboardStatCard`). */
export type DashboardCardState = 'loading' | 'error' | 'ready'

/** Résultat de `useDashboardWeight` (consommé par la carte « Poids »). */
export interface DashboardWeightCard {
  visible: boolean
  state: DashboardCardState
  progress: BodyWeightProgress | undefined
  onRetry: () => void
}

/**
 * Progression pondérale de la carte « Poids » du tableau de bord : uniquement
 * sur le PROPRE profil — l'API de suivi pondéral est propriétaire (404 sur un
 * profil partagé, sans révéler son existence). `visible` reste vrai tant que la
 * liste des sportifs se résout (squelette plutôt qu'un saut de mise en page) ;
 * la carte se masque ensuite dès que l'athlète consulté n'est pas propio.
 */
export function useDashboardWeight(): DashboardWeightCard {
  const athleteId = useActiveAthleteId()
  const athletesQuery = useAuthorizedAthletes()
  const ownId = findOwnProfile(athletesQuery.data ?? [])?.id ?? null
  const isOwn = athleteId !== null && ownId !== null && athleteId === ownId
  const visible = isOwn || (athleteId === null && athletesQuery.isPending)
  const query = useBodyWeightProgress(isOwn ? ownId : null)
  const state: DashboardCardState =
    !isOwn || query.isPending ? 'loading' : query.isError ? 'error' : 'ready'
  return {
    visible,
    state,
    progress: query.data,
    onRetry: () => {
      void query.refetch()
    },
  }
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
  // La synthèse par défaut (month/rms) : le bloc `sessions` suffit à l'étape
  // « première séance terminée » (`completed_count`).
  const summaryQuery = useAthleteSummary(athleteId)

  const signals: OnboardingSignals = {
    hasOwnProfile: findOwnProfile(athletesQuery.data ?? []) !== undefined,
    hasDevice: (devicesQuery.data?.results.length ?? 0) > 0,
    hasPcClient: (clientsQuery.data?.results ?? []).some(
      (client) => client.client_type === 'pc_agent',
    ),
    hasFirstSession: (summaryQuery.data?.sessions.completed_count ?? 0) > 0,
  }
  return {
    signals,
    // Compte neuf : la synthèse est désactivée (aucun profil visible) et resterait
    // « pending » indéfiniment — elle ne doit pas bloquer la checklist.
    isPending:
      athletesQuery.isPending ||
      devicesQuery.isPending ||
      clientsQuery.isPending ||
      (athleteId !== null && summaryQuery.isPending),
  }
}
