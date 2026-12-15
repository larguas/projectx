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
export type Side = components['schemas']['SideEnum'];

/**
 * Comparaison de deux placements (`GET /setups/compare/`) : niveau et raisons
 * fournis par le backend — affichés tels quels, jamais recalculés.
 */
export type SetupComparison = components['schemas']['SetupComparison'];

/** Corps de création d'un setup (`CreateSetupRequest`) : `athlete` est requis. */
export type CreateSetupInput = components['schemas']['CreateSetupRequest'];

/** Corps de mise à jour partielle (`PatchedUpdateSetupRequest`) : seuls `name`/`notes`. */
export type UpdateSetupInput = components['schemas']['PatchedUpdateSetupRequest'];

/**
 * Une entrée du remplacement des canaux (`SetupChannelInputSerializer`). Les
 * champs détaillés sont optionnels — leur absence fait un canal « simple ».
 *
 * `position_x` / `position_y` / `body_view` portent la géométrie du placement
 * visuel (créé dans l'éditeur web) : non éditables sur mobile, mais conservés
 * pour ne pas les perdre au remplacement des canaux d'un setup.
 *
 * Pas de champ `photo` : l'upload de photo est un non-objectif mobile (la
 * consultation des photos existantes reste — voir `mediaUrl`).
 */
export interface SetupChannelInput {
  device?: string | null;
  channel_id: number;
  muscle: string;
  side: Side;
  position_x?: number | null;
  position_y?: number | null;
  body_view?: 'front' | 'back' | null;
  position_note?: string;
  inter_electrode_distance_mm?: number | null;
  skin_prep_done?: boolean | null;
}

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
 * Appel sans corps de réponse (204) : seul le statut HTTP compte. Nécessaire
 * pour `DELETE` — `call` exige des données, absentes d'un 204.
 */
async function callNoContent(fn: () => Promise<ApiResult<undefined>>): Promise<void> {
  let result: ApiResult<undefined>;
  try {
    result = await fn();
  } catch {
    throw ApiError.network();
  }
  if (!result.response.ok) {
    throw toApiError(result.response.status, result.error);
  }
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

/** Création d'un setup pour un sportif (`POST /setups/`) : identité `(athlete, name, version)`. */
export function createSetup(input: CreateSetupInput): Promise<SensorSetup> {
  return call(() => api.POST('/api/v1/setups/', { body: input }));
}

/** Mise à jour partielle `name`/`notes` (`PATCH /setups/{id}/`) — refusé si figé (409 `setup_frozen`). */
export function updateSetup(id: string, input: UpdateSetupInput): Promise<SensorSetup> {
  return call(() => api.PATCH('/api/v1/setups/{id}/', { params: { path: { id } }, body: input }));
}

/** Suppression (`DELETE /setups/{id}/`) — refusé si utilisé, versions enfants ou calibrations (409). */
export function deleteSetup(id: string): Promise<void> {
  return callNoContent(() => api.DELETE('/api/v1/setups/{id}/', { params: { path: { id } } }));
}

/**
 * Remplacement ATOMIQUE de la liste complète des canaux (`PUT /setups/{id}/channels/`).
 *
 * Adaptation mobile : format JSON uniquement — le format multipart à clés
 * indexées du frontend n'existe que pour l'upload des photos (non-objectif
 * mobile). Champs absents normalisés en défauts (`side=na`, note vide…). La
 * réponse est la liste complète des canaux (non paginée).
 */
export function replaceChannels(
  id: string,
  channels: SetupChannelInput[],
): Promise<SetupChannel[]> {
  return call(() =>
    api.PUT('/api/v1/setups/{id}/channels/', {
      params: { path: { id } },
      body: {
        channels: channels.map((channel) => ({
          device: channel.device ?? null,
          channel_id: channel.channel_id,
          muscle: channel.muscle,
          side: channel.side,
          position_x: channel.position_x ?? null,
          position_y: channel.position_y ?? null,
          body_view: channel.body_view ?? null,
          position_note: channel.position_note ?? '',
          inter_electrode_distance_mm: channel.inter_electrode_distance_mm ?? null,
          skin_prep_done: channel.skin_prep_done ?? null,
        })),
      },
    }),
  );
}

/**
 * Nouvelle version (`POST /setups/{id}/new-version/`) : copie complète du setup
 * (canaux) ; `placement_unchanged` rattache les calibrations à la nouvelle
 * version. Fonctionne aussi sur un setup figé.
 */
export function createNewVersion(id: string, placement_unchanged: boolean): Promise<SensorSetup> {
  return call(() =>
    api.POST('/api/v1/setups/{id}/new-version/', {
      params: { path: { id } },
      body: { placement_unchanged },
    }),
  );
}

/**
 * Comparaison de deux versions (`GET /setups/compare/?a=&b=`) : niveau et
 * raisons viennent du backend. Un setup absent ou illisible renvoie `unknown`
 * (l'existence n'est jamais révélée — afficher en l'état).
 */
export function compareSetups(a: string, b: string): Promise<SetupComparison> {
  return call(() => api.GET('/api/v1/setups/compare/', { params: { query: { a, b } } }));
}