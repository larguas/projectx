import { api, ApiError, toApiError } from '@/api/client'
import type { components, operations } from '@/api/schema'

type AthleteProfile = components['schemas']['AthleteProfile']
type AthleteProfileRequest = components['schemas']['AthleteProfileRequest']
type PatchedAthleteProfileRequest = components['schemas']['PatchedAthleteProfileRequest']
type PaginatedAthleteProfileList = components['schemas']['PaginatedAthleteProfileList']
type AthleteSummary = components['schemas']['AthleteSummary']

/** Fenêtre glissante de la tendance (valeurs backend : `week` / `month` / `quarter`). */
export type AthleteSummaryPeriod = NonNullable<
  operations['athletes_summary']['parameters']['query']
>['period']
/** Indicateur de la tendance, id backend (`rms`, `mean_freq`, …). */
export type AthleteSummaryMetric = NonNullable<
  operations['athletes_summary']['parameters']['query']
>['metric']

/** Filtres de la liste (paramètres du backend). */
export interface AthletesQuery {
  sex?: components['schemas']['SexEnum']
  sport?: string
  /** Taille de page backend (`page_size`, max 200). */
  pageSize?: number
}

type ApiResult<TData> = { data?: TData; error?: unknown; response: Response }

/** Appelle un endpoint et renvoie les données typées (même convention que `authApi`). */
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

/** Sportifs visibles (propre profil + partages actifs) : liste paginée. */
export function listAthletes(
  page = 1,
  query: AthletesQuery = {},
): Promise<PaginatedAthleteProfileList> {
  const { pageSize, ...filters } = query
  return call(() =>
    api.GET('/api/v1/athletes/', {
      params: {
        query: { page, ...(pageSize !== undefined ? { page_size: pageSize } : {}), ...filters },
      },
    }),
  )
}

/** Détail d'un profil sportif visible (404 `not_found` sinon). */
export function getAthlete(id: string): Promise<AthleteProfile> {
  return call(() => api.GET('/api/v1/athletes/{id}/', { params: { path: { id } } }))
}

/**
 * Synthèse du tableau de bord (`GET /athletes/{id}/summary/`) : agrégations
 * calculées côté serveur — compteurs des fenêtres glissantes 7/30/90 jours,
 * durée cumulée, dernière séance, séances à examiner, activité quotidienne sur
 * 14 jours, heatmap annuelle sur 365 jours, agrégats muscles/groupes (fenêtre
 * fixe 30 j) et tendance par séance terminée de la fenêtre pour l'indicateur
 * demandé. `period` / `metric`
 * optionnels (défauts backend : `month` / `rms`) ; `zone` optionnel (code d'un
 * groupe musculaire : la tendance ne compte alors que les canaux du groupe).
 * Valeur inconnue : 400 `validation_error`. Profil non visible : 404
 * (l'existence n'est pas révélée).
 */
export function getAthleteSummary(
  athleteId: string,
  params: { period?: AthleteSummaryPeriod; metric?: AthleteSummaryMetric; zone?: string } = {},
): Promise<AthleteSummary> {
  return call(() =>
    api.GET('/api/v1/athletes/{athlete_pk}/summary/', {
      params: { path: { athlete_pk: athleteId }, query: params },
    }),
  )
}

/** Crée le propre profil sportif (un par utilisateur). */
export function createAthlete(input: AthleteProfileRequest): Promise<AthleteProfile> {
  return call(() => api.POST('/api/v1/athletes/', { body: input }))
}

/** Met à jour le propre profil sportif (propriétaire uniquement, `forbidden` sinon). */
export function updateAthlete(
  id: string,
  input: PatchedAthleteProfileRequest,
): Promise<AthleteProfile> {
  return call(() => api.PATCH('/api/v1/athletes/{id}/', { params: { path: { id } }, body: input }))
}

/**
 * Repère le profil « soi » dans une liste : le backend renseigne `email`
 * uniquement pour le propriétaire du profil (jamais pour un athlète partagé).
 */
export function findOwnProfile(athletes: readonly AthleteProfile[]): AthleteProfile | undefined {
  return athletes.find((athlete) => athlete.email !== null)
}

export type { AthleteProfile, AthleteProfileRequest, AthleteSummary, PatchedAthleteProfileRequest }
