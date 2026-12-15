/**
 * F09 (mobile) — calibrations d'un sportif : consultation et invalidation.
 *
 * Portage mobile de `calibrationApi.ts` du frontend. Les calibrations sont
 * créées par le module PC (acquisition guidée) — l'application ne fait que les
 * lister (filtres serveur : version, type, état) et les invalider avec un motif
 * conservé pour l'audit (action irréversible).
 */

import { api, ApiError, toApiError } from '@/api/client';
import type { components } from '@/api/schema';

export type Calibration = components['schemas']['Calibration'];
export type CalibrationType = components['schemas']['CalibrationTypeEnum'];

/** Page paginée de calibrations (`PaginatedCalibrationList`). */
export type CalibrationPage = components['schemas']['PaginatedCalibrationList'];

/**
 * Filtres serveur (`GET /athletes/{id}/calibrations/`) : clé absente = pas de
 * filtre. Construits dans un ordre stable (les clés vont dans la clé de cache).
 */
export interface CalibrationListFilters {
  setup?: string;
  type?: CalibrationType;
  applicable?: boolean;
}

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
 * Calibrations d'un sportif, paginées. `filters` optionnel : ne passer QUE des
 * clés renseignées (le schéma tolère l'absence = pas de filtre).
 */
export function listCalibrations(
  athleteId: string,
  page: number,
  filters?: CalibrationListFilters,
): Promise<CalibrationPage> {
  return call(() =>
    api.GET('/api/v1/athletes/{athlete_pk}/calibrations/', {
      params: { path: { athlete_pk: athleteId }, query: { page, ...filters } },
    }),
  );
}

/**
 * Invalidation irréversible (`POST /calibrations/{id}/invalidate/`) : le motif
 * est mémorisé sur la calibration. Requiert l'écriture sur le sportif (403
 * sinon — géré par l'interface, le backend reste l'autorité).
 */
export function invalidateCalibration(id: string, reason: string): Promise<Calibration> {
  return call(() =>
    api.POST('/api/v1/calibrations/{id}/invalidate/', {
      params: { path: { id } },
      body: { reason },
    }),
  );
}
