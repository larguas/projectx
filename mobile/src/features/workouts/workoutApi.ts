/**
 * F09 (mobile) — plans d'entraînement (workouts).
 *
 * Portage mobile de `frontend/src/features/workouts/workoutApi.ts`. Un plan =
 * un enchaînement ordonné d'exercices avec prescription openGym (séries,
 * reps OU durée, poids, repos, pyramide, circuits). Les lignes se remplacent
 * ENTES (`PUT /workouts/{id}/exercises/`) — jamais de PATCH ligne à ligne.
 */

import { api, ApiError, toApiError } from '@/api/client';
import type { components } from '@/api/schema';

export type PaginatedWorkoutList = components['schemas']['PaginatedWorkoutList'];
export type AthleteReference = components['schemas']['AthleteReference'];

/**
 * Entrée de `PUT /workouts/{id}/exercises/` : prescription openGym (schéma
 * généré) — séries requises, puis `target_reps` OU `target_seconds`,
 * `target_weight`, `rest_seconds` : tous optionnels et acceptant `null`.
 */
export type WorkoutExerciseInput = components['schemas']['WorkoutExerciseInputRequest'];

/**
 * Ligne de plan en lecture (schéma généré) : prescription openGym — `target_reps`,
 * `target_seconds`, `target_weight`, `rest_seconds` sont nullable (absence de
 * saisie = non prescrit ; le défaut d'affichage, ex. repos 90 s, est porté par
 * l'interface).
 */
export type WorkoutExercise = components['schemas']['WorkoutExercise'];

/** Plan en lecture, avec ses lignes ordonnées (schéma généré). */
export type Workout = components['schemas']['Workout'];

/**
 * Mode d'un circuit openGym (schéma généré) : `circuit` (tours par stations,
 * repos optionnel entre stations et entre tours), `emom` (une station par
 * marque de temps) ou `amrap` (maximum jusqu'au temps imparti).
 */
export type CircuitMode = components['schemas']['CircuitModeEnum'];

/** Corps de création de plan : `athlete` optionnel (PK d'un profil sportif). */
export type CreateWorkoutInput = components['schemas']['CreateWorkoutRequest'];

/** Corps de mise à jour partielle : `athlete` peut être remis à `null`. */
export type UpdateWorkoutInput = components['schemas']['PatchedUpdateWorkoutRequest'];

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

/** Appelle un endpoint sans corps de réponse (204). */
async function callNoContent(fn: () => Promise<ApiResult<unknown>>): Promise<void> {
  let result: ApiResult<unknown>;
  try {
    result = await fn();
  } catch {
    throw ApiError.network();
  }
  if (!result.response.ok) {
    throw toApiError(result.response.status, result.error);
  }
}

/** Plans visibles (propres + sportifs partagés avec `sessions:read`) : liste paginée. */
export function listWorkouts(page = 1): Promise<PaginatedWorkoutList> {
  return call(() => api.GET('/api/v1/workouts/', { params: { query: { page } } }));
}

/** Détail d'un plan (avec ses lignes ordonnées). Erreurs : `not_found` (404), `forbidden` (403). */
export function getWorkout(id: string): Promise<Workout> {
  return call(() => api.GET('/api/v1/workouts/{id}/', { params: { path: { id } } }));
}

/**
 * Crée un plan (201). Rattacher un sportif exige `sessions:write` sur son
 * profil (`forbidden` 403 sinon). Erreurs : `validation` (400), `forbidden` (403).
 */
export function createWorkout(input: CreateWorkoutInput): Promise<Workout> {
  return call(() => api.POST('/api/v1/workouts/', { body: input }));
}

/** Met à jour nom / notes / sportif rattaché. Erreurs : `forbidden` (403), `not_found` (404). */
export function updateWorkout(id: string, input: UpdateWorkoutInput): Promise<Workout> {
  return call(() => api.PATCH('/api/v1/workouts/{id}/', { params: { path: { id } }, body: input }));
}

/** Supprime un plan (204). Erreurs : `forbidden` (403), `not_found` (404). */
export function deleteWorkout(id: string): Promise<void> {
  return callNoContent(() => api.DELETE('/api/v1/workouts/{id}/', { params: { path: { id } } }));
}

/**
 * Remplace INTÉGRALEMENT les lignes du plan (`PUT /workouts/{id}/exercises/`) :
 * liste ordonnée complète, sans doublon. Chaque ligne porte la prescription
 * openGym : séries (1–10, requis), répétitions (1–100) OU durée (5–3600 s) —
 * XOR garanti côté UI — poids (kg), repos (s, `null` = défaut plateforme 90 s).
 * Les « circuits » openGym : des lignes CONSÉCUTIVES (≥ 2) partagent le même
 * jeton et la même configuration. Réponse : lignes réindexées 1..N.
 * Erreurs : `validation` (400), `forbidden` (403), `not_found` (404).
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
  );
}