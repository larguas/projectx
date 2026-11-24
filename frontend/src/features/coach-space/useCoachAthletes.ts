/**
 * F16 — Agrégation « sportifs du coach » pour le tableau de bord.
 *
 * Pas d'endpoint d'agrégat croisé côté backend : on compose les données déjà
 * servies (liste des sportifs autorisés, partages actifs, synthèse mensuelle
 * par sportif) sur un petit volume — la règle F16 « agrégations client sur de
 * petits volumes ». Les clés de requête sont celles des features d'origine
 * (athlètes, partages, synthèse F13) : le cache est partagé avec le reste de
 * l'app, aucune donnée n'est dupliquée.
 */

import { useQueries, useQuery } from '@tanstack/react-query'
import { useMemo } from 'react'

import { queryKeys } from '@/api/queryKeys'
import { BACKEND_METRIC_ID_BY_ID } from '@/features/analytics/mapping'
import type { AthleteProfile, AthleteSummary } from '@/features/athletes/athleteApi'
import { findOwnProfile, getAthleteSummary } from '@/features/athletes/athleteApi'
import { useAuthorizedAthletes } from '@/features/athletes/useAuthorizedAthletes'
import { useMyCoachProfile } from '@/features/coaches/useMyCoachProfile'
import { listGrants, type Grant } from '@/features/sharing/grantsApi'
import { listTeams } from '@/features/teams/teamApi'

/** Taille de page (max backend 200) : un coach suit peu de sportifs. */
const PAGE_SIZE = 100
/** Plafond de sécurité sur le suivi de `next`. */
const MAX_PAGES = 5

/**
 * Partages actifs m'adressant moi (coach) ou mon équipe, agrégés sur plusieurs
 * pages. Les grants d'équipe retournés par le backend sont déjà restreints aux
 * équipes dont l'utilisateur est membre ACTIF (même règle que `core.access`).
 *
 * `grantee_coach_id` référence le PROFIL coach, pas l'utilisateur : on n'ouvre
 * la requête qu'une fois le profil chargé (`enabled`) pour éviter un état où
 * les partages directs seraient filtrés par erreur.
 */
export function useCoachActiveGrants() {
  const coachProfile = useMyCoachProfile()
  const myCoachId = coachProfile.data?.id ?? null
  return useQuery({
    queryKey: [...queryKeys.grants.all, 'coach-active', myCoachId ?? 'anonymous'] as const,
    enabled: myCoachId !== null,
    queryFn: async () => {
      const grants: Grant[] = []
      let page = 1
      for (;;) {
        const data = await listGrants(page, { status: 'active', page_size: PAGE_SIZE })
        grants.push(...data.results)
        if (!data.next || page >= MAX_PAGES) break
        page += 1
      }
      // Un utilisateur cumulant sportif + coach voit aussi les partages qu'il a
      // ACCORDÉS (en tant que propriétaire de profil) : on ne garde que ceux qui
      // nous adressent l'accès.
      return grants.filter(
        (grant) => grant.grantee_type === 'team' || grant.grantee_coach_id === myCoachId,
      )
    },
  })
}

/** Noms d'équipe (id → nom) pour le regroupement par équipe du tableau de bord. */
export function useTeamNames() {
  return useQuery({
    queryKey: [...queryKeys.teams.all, 'names'] as const,
    queryFn: async () => {
      const names = new Map<string, string>()
      let page = 1
      for (;;) {
        const data = await listTeams(page)
        for (const team of data.results) names.set(team.id, team.name)
        if (!data.next || page >= MAX_PAGES) break
        page += 1
      }
      return names
    },
  })
}

/** Invitations en attente d'acceptation : grants `pending` adressés à mon profil coach. */
export function useCoachPendingGrants() {
  return useQuery({
    queryKey: [...queryKeys.grants.all, 'coach-pending'] as const,
    queryFn: () => listGrants(1, { status: 'pending', grantee_type: 'coach' }),
  })
}

/** Une ligne du tableau de bord coach : sportif + le partage qui m'accorde l'accès. */
export interface CoachAthleteRow {
  athlete: AthleteProfile
  /** Partage actif (direct ou via équipe) ; `null` si aucun trouvé. */
  grant: Grant | null
}

/** Ligne + synthèse mensuelle (rms) : état de chargement/erreur par sportif. */
export interface CoachAthleteEntry {
  row: CoachAthleteRow
  /** Synthèse `GET /athletes/{id}/summary/?period=month&metric=rms`. */
  summary: AthleteSummary | undefined
  /** Erreur de la synthèse (l'erreur d'un sportif ne casse pas la grille). */
  summaryError: Error | null
}

/**
 * Sportifs suivis par le coach : profils partagés actifs + partage associé
 * (scopes, expiration, type de bénéficiaire) + synthèse mensuelle. Le propre
 * profil est exclu : l'espace coach suit les AUTRES utilisateurs.
 */
export function useCoachAthletes() {
  const athletesQuery = useAuthorizedAthletes()
  const grantsQuery = useCoachActiveGrants()

  const rows: CoachAthleteRow[] = useMemo(() => {
    const athletes = athletesQuery.data ?? []
    const ownId = findOwnProfile(athletes)?.id
    const grantByAthlete = new Map<string, Grant>()
    for (const grant of grantsQuery.data ?? []) {
      // Un seul partage actif par sportif est attendu ; le premier l'emporte.
      if (!grantByAthlete.has(grant.athlete_id)) grantByAthlete.set(grant.athlete_id, grant)
    }
    return athletes
      .filter((athlete) => athlete.id !== ownId)
      .map((athlete) => ({ athlete, grant: grantByAthlete.get(athlete.id) ?? null }))
  }, [athletesQuery.data, grantsQuery.data])

  // Une seule entrée de hook (`useQueries`) quel que soit le nombre de sportifs :
  // la synthèse suit la clé F13 (partagée avec le tableau de bord).
  const summaryResults = useQueries({
    queries: rows.map((row) => ({
      queryKey: queryKeys.dashboard.summary(row.athlete.id, 'month', 'rms'),
      queryFn: () =>
        getAthleteSummary(row.athlete.id, {
          period: 'month',
          metric: BACKEND_METRIC_ID_BY_ID['rms'],
        }),
    })),
  })

  const entries: CoachAthleteEntry[] = rows.map((row, index) => ({
    row,
    summary: summaryResults[index].data,
    summaryError: summaryResults[index].isError ? (summaryResults[index].error ?? null) : null,
  }))

  return {
    entries,
    /** Liste des sportifs ou des partages encore en chargement. */
    isPending: athletesQuery.isPending || grantsQuery.isPending,
    error: athletesQuery.error ?? grantsQuery.error,
    refetch: () => Promise.all([athletesQuery.refetch(), grantsQuery.refetch()]),
  }
}
