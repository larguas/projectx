/**
 * Progression d'un indicateur (endpoint existant, feature 12 du backend) :
 * `GET /athletes/{pk}/progress/` — un point par séance terminée ET analysée
 * (run réussi courant, valeur calculable), tri chronologique croissant.
 *
 * Portage mobile de `frontend/src/features/comparison/comparisonApi.ts`
 * (`getProgress`) : valeurs, niveaux de comparabilité, baseline et caveats
 * viennent UNIQUEMENT du backend — le mobile affine et affiche, il ne
 * recalcule rien.
 */

import { api, ApiError, toApiError } from '@/api/client';
import type { components, operations } from '@/api/schema';

export type AthleteProgress = components['schemas']['AthleteProgress'];
export type AthleteProgressPoint = components['schemas']['AthleteProgressPoint'];
export type AthleteProgressBaseline = components['schemas']['AthleteProgressBaseline'];

/** Indicateur de progression (ids backend — mêmes valeurs que la synthèse). */
export type ProgressMetricParam = NonNullable<
  operations['athletes_progress']['parameters']['query']
>['metric'];

/** Paramètres réels de l'endpoint (bornes de période en dates ISO `YYYY-MM-DD`). */
export interface ProgressQuery {
  metric?: ProgressMetricParam;
  /** UUID d'exercice filtrant. */
  exercise?: string;
  from?: string;
  to?: string;
}

type ApiResult<TData> = { data?: TData; error?: unknown; response: Response };

/** Appelle un endpoint et renvoie les données typées (convention `muscleApi`). */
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
 * Progression d'un athlète. Erreurs stables : `invalid_criteria` (400),
 * `not_found` (404).
 */
export async function getProgress(
  athleteId: string,
  query: ProgressQuery = {},
): Promise<AthleteProgress> {
  return call(() =>
    api.GET('/api/v1/athletes/{athlete_pk}/progress/', {
      params: { path: { athlete_pk: athleteId }, query },
    }),
  );
}