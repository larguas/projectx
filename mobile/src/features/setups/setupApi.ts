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
import { env } from '@/lib/env';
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

/** Détail d'une version de setup (`GET /setups/{id}/`), canaux inclus. */
export async function getSetup(id: string): Promise<SensorSetup> {
  return call(() => api.GET('/api/v1/setups/{id}/', { params: { path: { id } } }));
}

/** Plafond de la remontée de lignée (miroir du frontend). */
const MAX_LINEAGE_DEPTH = 50;

/**
 * Lignée d'un setup (de la plus ancienne à la plus récente) : la chaîne `parent`
 * est remontée côté client — le backend n'expose pas d'endpoint lignée dédié
 * (N × `GET /setups/{id}/`). Plafond à 50 versions (miroir du frontend).
 */
export async function getSetupLineage(setupId: string): Promise<SensorSetup[]> {
  const chain: SensorSetup[] = [];
  let cursor: string | null = setupId;
  while (cursor !== null && chain.length < MAX_LINEAGE_DEPTH) {
    const version = await getSetup(cursor);
    chain.unshift(version);
    cursor = version.parent;
  }
  return chain;
}

/**
 * URL absolue d'un média servi sous `/media/` (photos de placement, images de
 * guide) : le backend renvoie un chemin relatif ; le mobile n'a pas de proxy
 * (contrairement au frontend en dev) — base = origine de l'API.
 */
export function mediaUrl(path: string | null): string | null {
  if (path === null || path === '') return null;
  return `${env.apiBaseUrl}/media/${path.replace(/^\/+/, '')}`;
}