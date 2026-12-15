/**
 * F09 — Guide de placement d'un muscle (`GET /muscles/{id}/placement-guide/`).
 *
 * Portage mobile de `frontend/src/features/setups/placementGuideApi.ts`. Un
 * muscle sans guide est un état vide attendu (404), jamais une erreur.
 */

import { api, ApiError, toApiError } from '@/api/client';
import type { components } from '@/api/schema';

export type PlacementGuide = components['schemas']['PlacementGuide'];

type ApiResult<TData> = { data?: TData; error?: unknown; response: Response };

/** Appelle un endpoint et renvoie les données typées (convention `setupApi`). */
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

/**
 * Guide de placement d'un muscle. Renvoie `null` quand le muscle n'a pas de
 * guide (404 — état vide attendu, pas une erreur à signaler).
 */
export async function getPlacementGuide(muscleId: string): Promise<PlacementGuide | null> {
  try {
    return await call(() =>
      api.GET('/api/v1/muscles/{muscle_pk}/placement-guide/', {
        params: { path: { muscle_pk: muscleId } },
      }),
    );
  } catch (error) {
    if (error instanceof ApiError && error.status === 404) return null;
    throw error;
  }
}