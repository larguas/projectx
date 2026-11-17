import { api, ApiError, toApiError } from '@/api/client'
import type { components } from '@/api/schema'
import type { CalibrationListFilters } from '@/api/queryKeys'

type RawPaginatedCalibrationList = components['schemas']['PaginatedCalibrationList']

export type Calibration = components['schemas']['Calibration']
export type CalibrationType = components['schemas']['CalibrationTypeEnum']

export type PaginatedCalibrationList = RawPaginatedCalibrationList

type ApiResult<TData> = { data?: TData; error?: unknown; response: Response }

/** Appelle un endpoint et renvoie les données typées (même convention que `exerciseApi`). */
async function call<TData>(fn: () => Promise<ApiResult<TData>>): Promise<TData> {
  let result: ApiResult<TData>
  try {
    result = await fn()
  } catch {
    throw ApiError.network()
  }
  if (result.error !== undefined) throw toApiError(result.response.status, result.error)
  return result.data as TData
}

/**
 * Calibrations d'un sportif (`GET /athletes/{id}/calibrations/`).
 * Filtres optionnels : `setup` (uuid de la version), `type`, `applicable`.
 */
export function listCalibrations(
  athleteId: string,
  page: number,
  filters?: CalibrationListFilters,
): Promise<PaginatedCalibrationList> {
  return call(() =>
    api.GET('/api/v1/athletes/{athlete_pk}/calibrations/', {
      params: {
        path: { athlete_pk: athleteId },
        // Les filtres `setup`/`type`/`applicable` sont gérés par le backend mais
        // absents du schéma OpenAPI (à corriger côté backend) : cast explicite.
        query: {
          page,
          ...(filters?.setup !== undefined ? { setup: filters.setup } : {}),
          ...(filters?.type !== undefined ? { type: filters.type } : {}),
          ...(filters?.applicable !== undefined ? { applicable: filters.applicable } : {}),
        } as never,
      },
    }),
  )
}

/**
 * Invalidation irréversible (`POST /calibrations/{id}/invalidate/`) :
 * le motif est mémorisé sur la calibration. Requiert `setups:write` (403 sinon).
 */
export function invalidateCalibration(id: string, reason: string): Promise<Calibration> {
  return call(() =>
    api.POST('/api/v1/calibrations/{id}/invalidate/', {
      params: { path: { id } },
      body: { reason },
    }),
  )
}
