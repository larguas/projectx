/**
 * F09 — Placements de capteurs : API des setups (versions + canaux).
 *
 * Portage mobile de `frontend/src/features/setups/setupApi.ts`. Socle LECTURE
 * SEULE : les opérations d'écriture (création, édition, nouvelle version,
 * remplacement de canaux) et la comparaison arrivent dans les phases suivantes.
 *
 * Règle transverse : le niveau de détail, l'état « figé » (`is_used`) et la
 * comparabilité viennent du backend — le mobile les affiche, ne les recalcule
 * pas.
 */

import { api, ApiError, toApiError } from '@/api/client';
import type { components } from '@/api/schema';

export type SensorSetup = components['schemas']['SensorSetup'];
export type SetupChannel = components['schemas']['SetupChannel'];
export type DetailLevel = components['schemas']['DetailLevelEnum'];

type ApiResult<TData> = { data?: TData; error?: unknown; response: Response };

/** Appelle un endpoint et renvoie les données typées (convention `progressApi`). */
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
 * Versions courantes des setups d'un sportif (`GET /athletes/{id}/setups/current/`).
 *
 * Adaptation mobile : une seule page (taille maximale) — le volume de versions
 * courantes par sportif est petit ; la pagination « page suivante » du frontend
 * est reportée. Même clé de cache que `SessionCreateSheet`
 * (`queryKeys.athleteSetupsCurrent`) : le cache est partagé, pas de doublon.
 */
export async function listCurrentSetups(athleteId: string): Promise<SensorSetup[]> {
  const data = await call(() =>
    api.GET('/api/v1/athletes/{athlete_pk}/setups/current/', {
      params: { path: { athlete_pk: athleteId }, query: { page_size: 100 } },
    }),
  );
  return data.results;
}