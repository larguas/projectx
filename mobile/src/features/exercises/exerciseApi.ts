/**
 * Accès API de la bibliothèque d'exercices — endpoints existants uniquement
 * (portage mobile de `frontend/src/features/exercises/exerciseApi.ts`, en
 * lecture seule : la gestion création/archivage vit dans `settings/exercises`).
 *
 * Endpoints consommés :
 * - `GET /api/v1/exercises/` — liste paginée (globaux + personnels), filtres
 *   serveur (recherche, zone corporelle, équipement, catégorie, type de
 *   mouvement, groupe musculaire).
 * - `GET /api/v1/exercises/facets/` — valeurs distinctes des filtres
 *   `body_part` / `equipment` / `category` (façon Library d'openGym).
 * - `GET /api/v1/exercises/{id}/` — détail d'un exercice.
 */

import { api, ApiError, toApiError } from '@/api/client';
import type { components } from '@/api/schema';

type Schemas = components['schemas'];

export type Exercise = Schemas['Exercise'];
export type ExerciseMuscle = Schemas['ExerciseMuscle'];
export type ExerciseMuscleRole = Schemas['ExerciseMuscleRoleEnum'];
export type MovementType = Schemas['MovementTypeEnum'];
export type PaginatedExerciseList = Schemas['PaginatedExerciseList'];
export type ExerciseFacets = Schemas['ExerciseFacets'];

/** Filtres de la bibliothèque (paramètres réels de `GET /exercises/`). */
export interface ExerciseListFilters {
  /** Recherche texte sur le nom (backend : `search`). */
  search?: string;
  /** ID d'un groupe musculaire du catalogue (`muscles__muscle_group`). */
  muscleGroup?: string;
  /** Zone corporelle (`body_part`). */
  bodyPart?: string;
  /** Équipement (`equipment`). */
  equipment?: string;
  /** Catégorie (`category`). */
  category?: string;
  /** Type de mouvement (`movement_type`). */
  movementType?: MovementType;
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
 * Taille de page explicite : la bibliothèque mobile affiche une liste courte
 * (50 exercices tiennent l'écran d'exploration), pagination gérée par le
 * backend si besoin (`count` reste disponible pour un futur « voir plus »).
 */
export const PAGE_SIZE = 50;

/** Bibliothèque d'exercices visibles (globaux + personnels), non archivés. */
export async function listExercises(
  page = 1,
  filters?: ExerciseListFilters,
): Promise<PaginatedExerciseList> {
  // Les filtres vides ne sont pas transmis au backend (même convention que le
  // frontend : `null`/`''` → `undefined`).
  const query = {
    page,
    page_size: PAGE_SIZE,
    is_archived: false,
    ...(filters?.search?.trim() ? { search: filters.search.trim() } : {}),
    ...(filters?.muscleGroup ? { muscles__muscle_group: filters.muscleGroup } : {}),
    ...(filters?.bodyPart ? { body_part: filters.bodyPart } : {}),
    ...(filters?.equipment ? { equipment: filters.equipment } : {}),
    ...(filters?.category ? { category: filters.category } : {}),
    ...(filters?.movementType ? { movement_type: filters.movementType } : {}),
  };
  return call(() => api.GET('/api/v1/exercises/', { params: { query } }));
}

/**
 * Facettes de la bibliothèque (`GET /exercises/facets/`) : valeurs distinctes
 * non vides, triées alphabétiquement, pour alimenter les filtres de
 * l'écran Exercices. Taxonomie partagée, sans pagination.
 */
export async function listExerciseFacets(): Promise<ExerciseFacets> {
  return call(() => api.GET('/api/v1/exercises/facets/'));
}

/** Détail d'un exercice. Erreurs stables : `not_found` (404), `forbidden` (403). */
export async function getExercise(id: string): Promise<Exercise> {
  return call(() => api.GET('/api/v1/exercises/{id}/', { params: { path: { id } } }));
}

/**
 * Résout une URL média relative (`/media/...`, renvoyée par le backend pour
 * `image_url` / `animation_url`) contre l'origine de l'API. Les URLs déjà
 * absolues sont laissées telles quelles ; `null` → `null`.
 */
export function resolveMediaUrl(url: string | null | undefined, apiOrigin: string): string | null {
  if (!url) return null;
  if (/^https?:\/\//i.test(url)) return url;
  return `${apiOrigin}${url.startsWith('/') ? '' : '/'}${url}`;
}