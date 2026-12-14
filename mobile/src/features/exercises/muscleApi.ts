/**
 * Catalogue musculaire (lecture seule) — portage mobile de
 * `frontend/src/features/exercises/muscleApi.ts`. Alimente les libellés de
 * muscles (insights, exercices, placements).
 */

import { api, ApiError, toApiError } from '@/api/client';
import type { components } from '@/api/schema';

type Schemas = components['schemas'];

export type Muscle = Schemas['Muscle'];
export type MuscleGroup = Schemas['MuscleGroup'];
export type PaginatedMuscleList = Schemas['PaginatedMuscleList'];
export type PaginatedMuscleGroupList = Schemas['PaginatedMuscleGroupList'];

type ApiResult<TData> = { data?: TData; error?: unknown; response: Response };

/** Appelle un endpoint et renvoie les données typées. */
async function call<TData>(fn: () => Promise<ApiResult<TData>>): Promise<TData> {
  let result: ApiResult<TData>;
  try {
    result = await fn();
  } catch {
    throw ApiError.network();
  }
  if (!result.response.ok || result.data === undefined) {
    throw toApiError(result.response.status, result.error);
  }
  return result.data;
}

/** Catalogue des muscles (lecture seule), filtrable par groupe et recherche texte. */
export function listMuscles(
  page = 1,
  filters?: { muscle_group?: string; search?: string },
): Promise<PaginatedMuscleList> {
  return call(() => api.GET('/api/v1/muscles/', { params: { query: { page, ...filters } } }));
}

/** Catalogue des groupes musculaires (lecture seule) : liste paginée. */
export function listMuscleGroups(page = 1): Promise<PaginatedMuscleGroupList> {
  return call(() => api.GET('/api/v1/muscle-groups/', { params: { query: { page } } }));
}