import { api, ApiError, toApiError } from '@/api/client'
import type { components } from '@/api/schema'

type AthleteProfile = components['schemas']['AthleteProfile']
type AthleteProfileRequest = components['schemas']['AthleteProfileRequest']
type PatchedAthleteProfileRequest = components['schemas']['PatchedAthleteProfileRequest']
type PaginatedAthleteProfileList = components['schemas']['PaginatedAthleteProfileList']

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

export type { AthleteProfile, AthleteProfileRequest, PatchedAthleteProfileRequest }
