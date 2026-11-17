import { api, ApiError, toApiError } from '@/api/client'
import type { components } from '@/api/schema'

type Muscle = components['schemas']['Muscle']
type MuscleGroup = components['schemas']['MuscleGroup']
type PaginatedMuscleList = components['schemas']['PaginatedMuscleList']
type PaginatedMuscleGroupList = components['schemas']['PaginatedMuscleGroupList']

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

/** Catalogue des muscles (lecture seule), filtrable par groupe et recherche texte. */
export function listMuscles(
  page = 1,
  filters?: { muscle_group?: string; search?: string },
): Promise<PaginatedMuscleList> {
  return call(() => api.GET('/api/v1/muscles/', { params: { query: { page, ...filters } } }))
}

/** Catalogue des groupes musculaires (lecture seule) : liste paginée. */
export function listMuscleGroups(page = 1): Promise<PaginatedMuscleGroupList> {
  return call(() => api.GET('/api/v1/muscle-groups/', { params: { query: { page } } }))
}

export type { Muscle, MuscleGroup }
