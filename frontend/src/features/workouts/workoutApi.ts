import { api, ApiError, toApiError } from '@/api/client'
import type { components } from '@/api/schema'

export type Workout = components['schemas']['Workout']
export type PaginatedWorkoutList = components['schemas']['PaginatedWorkoutList']
type AthleteReference = components['schemas']['AthleteReference']
type WorkoutExercise = components['schemas']['WorkoutExercise']
type WorkoutExerciseInput = components['schemas']['WorkoutExerciseInputRequest']

/** Corps de création de plan (`CreateWorkoutRequest`, documenté dans le schéma généré) : `athlete` est optionnel (PK d'un profil sportif). */
export type CreateWorkoutInput = components['schemas']['CreateWorkoutRequest']

/** Corps de mise à jour partielle (`PatchedUpdateWorkoutRequest`) : `athlete` peut être remis à `null`. */
export type UpdateWorkoutInput = components['schemas']['PatchedUpdateWorkoutRequest']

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

/** Plans d'entraînement visibles (propres + sportifs partagés avec `sessions:read`) : liste paginée. */
export function listWorkouts(page = 1): Promise<PaginatedWorkoutList> {
  return call(() => api.GET('/api/v1/workouts/', { params: { query: { page } } }))
}

/** Détail d'un plan (avec ses lignes ordonnées). Erreurs stables : `not_found` (404), `forbidden` (403). */
export function getWorkout(id: string): Promise<Workout> {
  return call(() => api.GET('/api/v1/workouts/{id}/', { params: { path: { id } } }))
}

/**
 * Crée un plan (201). Rattacher un sportif exige `sessions:write` sur son
 * profil (`forbidden` 403 sinon). Erreurs stables : `validation` (400),
 * `forbidden` (403).
 */
export function createWorkout(input: CreateWorkoutInput): Promise<Workout> {
  return call(() => api.POST('/api/v1/workouts/', { body: input }))
}

/** Met à jour nom / notes / sportif rattaché. Erreurs stables : `forbidden` (403), `not_found` (404). */
export function updateWorkout(id: string, input: UpdateWorkoutInput): Promise<Workout> {
  return call(() => api.PATCH('/api/v1/workouts/{id}/', { params: { path: { id } }, body: input }))
}

/** Supprime un plan. Erreurs stables : `forbidden` (403), `not_found` (404). */
export function deleteWorkout(id: string): Promise<void> {
  return callVoid(() => api.DELETE('/api/v1/workouts/{id}/', { params: { path: { id } } }))
}

/**
 * Remplace INTÉGRALEMENT les lignes du plan (`PUT /workouts/{id}/exercises/`) :
 * liste ordonnée complète, sans doublon, séries et reps ≥ 1. Le backend renvoie
 * un tableau PLAIN de lignes réindexées (contrat déclaré dans le schéma).
 * Erreurs stables : `validation` (400), `forbidden` (403, exercice invisible ou
 * plan non modifiable), `not_found` (404).
 */
export function replaceWorkoutExercises(
  id: string,
  exercises: WorkoutExerciseInput[],
): Promise<WorkoutExercise[]> {
  return call(() =>
    api.PUT('/api/v1/workouts/{id}/exercises/', {
      params: { path: { id } },
      body: { exercises },
    }),
  )
}

export type { AthleteReference, WorkoutExercise, WorkoutExerciseInput }
