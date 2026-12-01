import { api, ApiError, toApiError } from '@/api/client'
import type { components } from '@/api/schema'

type CoachProfile = components['schemas']['CoachProfile']
type CoachProfileRequest = components['schemas']['CoachProfileRequest']
type PatchedCoachProfileRequest = components['schemas']['PatchedCoachProfileRequest']
type PaginatedCoachProfileList = components['schemas']['PaginatedCoachProfileList']

/** Filtres de l’annuaire (paramètres du backend). */
export interface CoachesQuery {
  /** Recherche insensible à la casse sur la structure / organisation. */
  organization_name?: string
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

/** Annuaire des coachs (profils publics) : liste paginée. */
export function listCoaches(
  page = 1,
  query: CoachesQuery = {},
): Promise<PaginatedCoachProfileList> {
  return call(() => api.GET('/api/v1/coaches/', { params: { query: { page, ...query } } }))
}

/** Profil d’un coach (annuaire + détail). */
export function getCoach(id: string): Promise<CoachProfile> {
  return call(() => api.GET('/api/v1/coaches/{id}/', { params: { path: { id } } }))
}

/**
 * Le propre profil coach (`GET /coaches/me/`) : permet de repérer « soi »
 * côté serveur, sans persister d'identifiant en local. Erreurs stables :
 * `not_found` (404) si le profil n'est pas encore activé,
 * `subscription_required` (403) si l'abonnement Coach n'est pas actif.
 */
export function getMyCoachProfile(): Promise<CoachProfile> {
  return call(() => api.GET('/api/v1/coaches/me/'))
}

/**
 * Crée le propre profil coach ; le corps est optionnel.
 * Erreurs stables : `conflict` (409) si un profil existe déjà,
 * `subscription_required` (403) sans abonnement Coach actif.
 */
export function createCoachProfile(input: CoachProfileRequest = {}): Promise<CoachProfile> {
  return call(() => api.POST('/api/v1/coaches/', { body: input }))
}

/**
 * Met à jour le propre profil coach (propriétaire uniquement, `forbidden` sinon).
 * Erreurs stables : `subscription_required` (403) sans abonnement Coach actif.
 */
export function updateCoachProfile(
  id: string,
  input: PatchedCoachProfileRequest,
): Promise<CoachProfile> {
  return call(() => api.PATCH('/api/v1/coaches/{id}/', { params: { path: { id } }, body: input }))
}

export type { CoachProfile, CoachProfileRequest, PatchedCoachProfileRequest }
