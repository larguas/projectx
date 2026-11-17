import { api, ApiError, toApiError } from '@/api/client'
import type { components } from '@/api/schema'

type RawExercise = components['schemas']['Exercise']
type RawPaginatedExerciseList = components['schemas']['PaginatedExerciseList']
type MovementType = components['schemas']['MovementTypeEnum']
export type ExerciseMuscleRole = components['schemas']['ExerciseMuscleRoleEnum']

/** Une entrée de la liste ``muscles`` d'une création/mise à jour (`ExerciseMuscleInputSerializer`). */
export interface ExerciseMuscleEntry {
  muscle: string
  role: ExerciseMuscleRole
}

/**
 * Forme RÉELLEMENT renvoyée par le backend pour `Exercise.muscles` : une liste
 * d'identifiants bruts, au lieu du contrat `{id, muscle, role}`. Le sérialiseur
 * utilise le champ M2M `Exercise.muscles` (objets `Muscle`) au lieu des liens
 * `muscle_links`, si bien que les champs `muscle` et `role` sont sautés
 * (`SkipField`) — à corriger côté backend. Les noms se rejoignent donc côté
 * client avec le catalogue `/api/v1/muscles/` ; les rôles ne sont pas
 * disponibles en lecture.
 */
export type ExerciseMuscleRef = { id: string }

/** Exercice, muscles retypés sur la forme réellement observée (voir `ExerciseMuscleRef`). */
export type Exercise = Omit<RawExercise, 'muscles'> & { muscles: ExerciseMuscleRef[] }

export type PaginatedExerciseList = Omit<RawPaginatedExerciseList, 'results'> & {
  results: Exercise[]
}

/** Corps de création d'exercice (`CreateExerciseSerializer`) : `is_global` est déduit du statut staff puis gelé. */
export interface CreateExerciseInput {
  name: string
  description?: string
  movement_type?: MovementType
  default_parameters?: Record<string, unknown>
  muscles?: ExerciseMuscleEntry[]
}

/** Corps de mise à jour partielle (`UpdateExerciseSerializer`) : tous les champs sont optionnels. */
export interface UpdateExerciseInput {
  name?: string
  description?: string
  movement_type?: MovementType
  default_parameters?: Record<string, unknown>
  is_archived?: boolean
  muscles?: ExerciseMuscleEntry[]
}

/** Filtres de la bibliothèque (paramètres réels de `GET /exercises/`). */
export interface ExerciseListFilters {
  search?: string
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

/** Retype un exercice sur la forme réelle des muscles (bug backend documenté ci-dessus). */
function asExercise(raw: RawExercise): Exercise {
  return raw as unknown as Exercise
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
    muscles__muscle_group: filters?.muscles__muscle_group,
    is_global: filters?.is_global ?? undefined,
    movement_type: filters?.movement_type,
    is_archived: filters?.is_archived ?? undefined,
  }
  return call(() => api.GET('/api/v1/exercises/', { params: { query } })).then((data) => ({
    ...data,
    results: data.results.map(asExercise),
  }))
}

/** Détail d'un exercice. Erreurs stables : `not_found` (404), `forbidden` (403). */
export function getExercise(id: string): Promise<Exercise> {
  return call(() => api.GET('/api/v1/exercises/{id}/', { params: { path: { id } } })).then(
    asExercise,
  )
}

/**
 * Crée un exercice personnel (`is_global` déduit côté backend, 201). Le client
 * généré déclare `ExerciseRequest` sans le champ `muscles` (schéma obsolète —
 * à corriger côté backend) : on caste pour transmettre le corps typé réel.
 * Erreurs stables : `validation` (400), `forbidden` (403).
 */
export function createExercise(input: CreateExerciseInput): Promise<Exercise> {
  return call(() => api.POST('/api/v1/exercises/', { body: input as never })).then(asExercise)
}

/** Met à jour un exercice (propriétaire ; les globaux sont en lecture seule). Erreurs stables : `forbidden` (403), `not_found` (404). */
export function updateExercise(id: string, input: UpdateExerciseInput): Promise<Exercise> {
  return call(() =>
    // Le client généré déclare `PatchedExerciseRequest` sans le champ
    // `muscles` (schéma obsolète — à corriger côté backend) : on caste.
    api.PATCH('/api/v1/exercises/{id}/', { params: { path: { id } }, body: input as never }),
  ).then(asExercise)
}

/** Supprime un exercice personnel. Erreurs stables : `forbidden` (403), `not_found` (404). */
export function deleteExercise(id: string): Promise<void> {
  return callVoid(() => api.DELETE('/api/v1/exercises/{id}/', { params: { path: { id } } }))
}

export type { MovementType }
