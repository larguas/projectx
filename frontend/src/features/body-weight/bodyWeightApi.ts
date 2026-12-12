/**
 * API du suivi du poids de corps (feature 15 backend / F22 frontend).
 *
 * Accès strictement propriétaire : le backend renvoie 404 sur le profil d'un
 * autre utilisateur (l'existence n'est jamais révélée). Les appels échouent
 * donc en `ApiError` — la page ne propose le suivi que sur le PROPRE profil.
 */

import { api, ApiError, toApiError } from '@/api/client'
import type { components } from '@/api/schema'

import type { BodyWeightListFilters } from '@/api/queryKeys'

type Schemas = components['schemas']

/** Pesée horodatée (liste et détail). */
export type WeightEntry = Schemas['WeightEntry']
/** Création d'une pesée (`measured_on` optionnel, défaut : aujourd'hui). */
export type WeightEntryCreate = Schemas['WeightEntryCreateRequest']
/** Mise à jour partielle d'une pesée (champs optionnels). */
export type WeightEntryUpdate = Schemas['PatchedWeightEntryUpdateRequest']
/** Liste paginée des pesées. */
export type PaginatedWeightEntries = Schemas['PaginatedWeightEntryList']
/** Plan de suivi (objectif, fréquence, rappels). */
export type WeightPlan = Schemas['WeightPlan']
/** Mise à jour du plan (PUT, champs optionnels appliqués si présents). */
export type WeightPlanInput = Schemas['WeightPlanInputRequest']
/** Fréquence de pesée (`daily` / `weekly` / `biweekly` / `monthly` / `custom`). */
export type WeightFrequency = Schemas['WeightFrequencyEnum']
/** Synthèse de progression (calculée côté serveur). */
export type BodyWeightProgress = Schemas['BodyWeightProgress']
/** Direction suggérée par l'écart à l'objectif. */
export type WeightDirection = Schemas['DirectionEnum']
/** Point de la série de progression. */
export type WeightPoint = Schemas['WeightPoint']
/** État du check-in (« la prochaine pesée est-elle due ? »). */
export type CheckInStatus = Schemas['CheckInStatus']

type ApiResult<TData> = { data?: TData; error?: unknown; response: Response }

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

/** Pesées d'un sportif (ordre antéchronologique), filtres de période optionnels. */
export function listWeightEntries(
  athleteId: string,
  filters: BodyWeightListFilters = {},
  page = 1,
): Promise<PaginatedWeightEntries> {
  return call(() =>
    api.GET('/api/v1/athletes/{athlete_pk}/body-weight/', {
      params: {
        path: { athlete_pk: athleteId },
        query: {
          page,
          ...(filters.from !== undefined ? { from: filters.from } : {}),
          ...(filters.to !== undefined ? { to: filters.to } : {}),
        },
      },
    }),
  )
}

/** Enregistre une pesée (409 `entry_exists` si une pesée existe déjà ce jour). */
export function createWeightEntry(
  athleteId: string,
  input: WeightEntryCreate,
): Promise<WeightEntry> {
  return call(() =>
    api.POST('/api/v1/athletes/{athlete_pk}/body-weight/', {
      params: { path: { athlete_pk: athleteId } },
      body: input,
    }),
  )
}

/** Met à jour une pesée (champs optionnels ; conflit de date : 409). */
export function updateWeightEntry(
  athleteId: string,
  entryId: string,
  input: WeightEntryUpdate,
): Promise<WeightEntry> {
  return call(() =>
    api.PATCH('/api/v1/athletes/{athlete_pk}/body-weight/{id}/', {
      params: { path: { athlete_pk: athleteId, id: entryId } },
      body: input,
    }),
  )
}

/** Supprime une pesée. */
export function deleteWeightEntry(athleteId: string, entryId: string): Promise<void> {
  return callVoid(() =>
    api.DELETE('/api/v1/athletes/{athlete_pk}/body-weight/{id}/', {
      params: { path: { athlete_pk: athleteId, id: entryId } },
    }),
  )
}

/** Plan de suivi effectif du sportif (défauts si jamais personnalisé). */
export function getWeightPlan(athleteId: string): Promise<WeightPlan> {
  return call(() =>
    api.GET('/api/v1/athletes/{athlete_pk}/body-weight/plan/', {
      params: { path: { athlete_pk: athleteId } },
    }),
  )
}

/** Met à jour le plan (PUT tolérant : champs optionnels appliqués si présents). */
export function updateWeightPlan(athleteId: string, input: WeightPlanInput): Promise<WeightPlan> {
  return call(() =>
    api.PUT('/api/v1/athletes/{athlete_pk}/body-weight/plan/', {
      params: { path: { athlete_pk: athleteId } },
      body: input,
    }),
  )
}

/** Progression pondérale : points, tendance, écart à l'objectif, check-in. */
export function getBodyWeightProgress(athleteId: string): Promise<BodyWeightProgress> {
  return call(() =>
    api.GET('/api/v1/athletes/{athlete_pk}/body-weight/progress/', {
      params: { path: { athlete_pk: athleteId } },
    }),
  )
}
