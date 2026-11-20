import { api, ApiError, toApiError } from '@/api/client'
import type { components } from '@/api/schema'

export type Exercise = components['schemas']['Exercise']
export type PaginatedExerciseList = components['schemas']['PaginatedExerciseList']
type MovementType = components['schemas']['MovementTypeEnum']
export type ExerciseMuscleRole = components['schemas']['ExerciseMuscleRoleEnum']

/** Corps de création d'exercice (`CreateExerciseRequest`, documenté dans le schéma généré). */
export type CreateExerciseInput = components['schemas']['CreateExerciseRequest']

/** Corps de mise à jour partielle (`PatchedUpdateExerciseRequest`) : tous les champs sont optionnels. */
export type UpdateExerciseInput = components['schemas']['PatchedUpdateExerciseRequest']

/** Filtres de la bibliothèque (paramètres réels de `GET /exercises/`). */
export interface ExerciseListFilters {
  search?: string
  /** ID d'un muscle du catalogue (`muscle`). */
  muscle?: string
  /** ID d'un groupe musculaire du catalogue (`muscles__muscle_group`). */
  muscles__muscle_group?: string
  is_global?: boolean | null
  movement_type?: MovementType
  is_archived?: boolean | null
}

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

/** Appelle un endpoint sans corps de réponse (204). */
async function callVoid(fn: () => Promise<ApiResult<unknown>>): Promise<void> {
  let result: ApiResult<unknown>
  try {
    result = await fn()
  } catch {
    throw ApiError.network()
  }
  if (!result.response.ok) {
    throw toApiError(result.response.status, result.error)
  }
}

/** Bibliothèque d'exercices visibles (globaux + personnels) : liste paginée, filtres du backend. */
export function listExercises(
  page = 1,
  filters?: ExerciseListFilters,
): Promise<PaginatedExerciseList> {
  // `null` (filtre « tous ») n'est pas transmise au backend (`undefined`).
  const query = {
    page,
    search: filters?.search,
    muscle: filters?.muscle,
    muscles__muscle_group: filters?.muscles__muscle_group,
    is_global: filters?.is_global ?? undefined,
    movement_type: filters?.movement_type,
    is_archived: filters?.is_archived ?? undefined,
  }
  return call(() => api.GET('/api/v1/exercises/', { params: { query } }))
}

/** Détail d'un exercice. Erreurs stables : `not_found` (404), `forbidden` (403). */
export function getExercise(id: string): Promise<Exercise> {
  return call(() => api.GET('/api/v1/exercises/{id}/', { params: { path: { id } } }))
}

/**
 * Crée un exercice personnel (`is_global` déduit côté backend, 201). Erreurs
 * stables : `validation` (400), `forbidden` (403).
 */
export function createExercise(input: CreateExerciseInput): Promise<Exercise> {
  return call(() => api.POST('/api/v1/exercises/', { body: input }))
}

/** Met à jour un exercice (propriétaire ; les globaux sont en lecture seule). Erreurs stables : `forbidden` (403), `not_found` (404). */
export function updateExercise(id: string, input: UpdateExerciseInput): Promise<Exercise> {
  return call(() => api.PATCH('/api/v1/exercises/{id}/', { params: { path: { id } }, body: input }))
}

/** Supprime un exercice personnel. Erreurs stables : `forbidden` (403), `not_found` (404). */
export function deleteExercise(id: string): Promise<void> {
  return callVoid(() => api.DELETE('/api/v1/exercises/{id}/', { params: { path: { id } } }))
}

export type { MovementType }
