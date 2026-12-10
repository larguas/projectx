import { api, ApiError, toApiError } from '@/api/client'
import type { components } from '@/api/schema'

export type Exercise = components['schemas']['Exercise']
export type ExerciseImageLibrary = components['schemas']['ExerciseImageLibrary']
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
  /** Zone corporelle (`body_part`). */
  body_part?: string
  /** Équipement (`equipment`). */
  equipment?: string
  /** Catégorie (`category`). */
  category?: string
}

/** Facettes de la bibliothèque : valeurs distinctes non vides, triées alphabétiquement. */
export type ExerciseFacets = components['schemas']['ExerciseFacets']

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

/** Taille de page explicitée : la pagination affichée (compte des pages) est cohérente avec le backend. */
export const PAGE_SIZE = 50

/** Bibliothèque d'exercices visibles (globaux + personnels) : liste paginée, filtres du backend. */
export function listExercises(
  page = 1,
  filters?: ExerciseListFilters,
): Promise<PaginatedExerciseList> {
  // `null` (filtre « tous ») n'est pas transmise au backend (`undefined`).
  const query = {
    page,
    page_size: PAGE_SIZE,
    search: filters?.search,
    muscle: filters?.muscle,
    muscles__muscle_group: filters?.muscles__muscle_group,
    is_global: filters?.is_global ?? undefined,
    movement_type: filters?.movement_type,
    is_archived: filters?.is_archived ?? undefined,
    body_part: filters?.body_part,
    equipment: filters?.equipment,
    category: filters?.category,
  }
  return call(() => api.GET('/api/v1/exercises/', { params: { query } }))
}

/**
 * Facettes de la bibliothèque (`GET /exercises/facets/`) : valeurs distinctes
 * des filtres `body_part` / `equipment` / `category`, pour alimenter le picker
 * d'exercices. Taxonomie partagée (pas de donnée sensible), sans pagination.
 */
export function listExerciseFacets(): Promise<ExerciseFacets> {
  return call(() => api.GET('/api/v1/exercises/facets/'))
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

/** Bibliothèque de photos d'exercices partagée (lecture seule) — l'alimentation du picker. */
export function listExerciseImageLibrary(search?: string): Promise<ExerciseImageLibrary[]> {
  // `null` (recherche vide) n'est pas transmise au backend (`undefined`).
  return call(() =>
    api.GET('/api/v1/exercises/images/library/', {
      params: { query: { search: search?.trim() || undefined } },
    }),
  )
}

/**
 * Formulaire multipart d'upload de photo (`photo=<fichier>`) : fonction pure,
 * testée sans réseau (même convention que `setupApi.buildChannelsForm`).
 */
export function buildImageUploadForm(photo: File): FormData {
  const form = new FormData()
  form.append('photo', photo)
  return form
}

/**
 * Choisit la photo d'un exercice (picker bibliothèque) ou retire la photo
 * (`library_slug: null`). Pour un upload, `photo` est un fichier — l'appel
 * part en multipart (le contrat de transport est couvert par
 * `buildImageUploadForm` ; le serveur n'est pas appelé ici).
 */
export function setExerciseImage(
  id: string,
  input: { library_slug?: string | null; photo?: File },
): Promise<Exercise> {
  if (input.photo) {
    const photo = input.photo
    // Le corps de l'opération est typé `SetExerciseImageRequest` (JSON) ; le
    // format multipart à clé unique (`photo`) accepté par le backend n'est pas
    // modélisé dans le schéma : cast justifié, openapi-fetch transmet tel quel
    // un `FormData` en `multipart/form-data` (même convention que `setupApi`).
    return call(() =>
      api.POST('/api/v1/exercises/{id}/image/', {
        params: { path: { id } },
        body: buildImageUploadForm(photo) as never,
      }),
    )
  }
  return call(() =>
    api.POST('/api/v1/exercises/{id}/image/', {
      params: { path: { id } },
      body: { library_slug: input.library_slug ?? null },
    }),
  )
}

/** Supprime un exercice personnel. Erreurs stables : `forbidden` (403), `not_found` (404). */
export function deleteExercise(id: string): Promise<void> {
  return callVoid(() => api.DELETE('/api/v1/exercises/{id}/', { params: { path: { id } } }))
}

export type { MovementType }
