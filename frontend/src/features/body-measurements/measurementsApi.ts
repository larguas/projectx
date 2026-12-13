/**
 * API des mensurations corporelles (feature 17 backend / F24 frontend).
 *
 * Accès strictement propriétaire : le backend renvoie 404 sur le profil d'un
 * autre utilisateur (l'existence n'est jamais révélée). Les appels échouent
 * donc en `ApiError` — la page ne propose le suivi que sur le PROPRE profil.
 *
 * Types dérivés du client généré (`make api-client`) : aucun schéma écrit à la
 * main. Les libellés/repères et l'indicateur `bilateral` des points viennent
 * du catalogue backend (`sites/`) ; les coordonnées de rendu sont la
 * responsabilité du frontend (`measurement-points`).
 */

import { api, ApiError, toApiError } from '@/api/client'
import type { components } from '@/api/schema'

import type { MeasurementListFilters } from '@/api/queryKeys'

type Schemas = components['schemas']

/** Point du catalogue tel qu'exposé (`sites/`). */
export type MeasurementSite = Schemas['MeasurementSite']
/** Valeur d'une séance (point + tour de mètre en cm). */
export type MeasurementValue = Schemas['MeasurementValue']
/** Valeur à saisir (création / remplacement). */
export type MeasurementValueInput = Schemas['MeasurementValueInputRequest']
/** Séance de mensurations (liste et détail). */
export type MeasurementEntry = Schemas['MeasurementEntry']
/** Création d'une séance (`measured_on` optionnel, défaut : aujourd'hui). */
export type MeasurementEntryCreate = Schemas['MeasurementEntryCreateRequest']
/** Mise à jour d'une séance ; `values` présent = REMPLACEMENT COMPLET. */
export type MeasurementEntryUpdate = Schemas['PatchedMeasurementEntryUpdateRequest']
/** Liste paginée des séances. */
export type PaginatedMeasurementEntries = Schemas['PaginatedMeasurementEntryList']
/** Synthèse de suivi (séries par point ET côté, calculs côté serveur). */
export type MeasurementProgress = Schemas['MeasurementProgress']
/** Série de suivi d'un point ET D'UN CÔTÉ (points, dernière valeur, écart…). */
export type MeasurementSiteSeries = Schemas['MeasurementSiteSeries']
/** Point d'une série de suivi (date + valeur cm). */
export type MeasurementPoint = Schemas['MeasurementPoint']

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

/** Séances de mensurations d'un sportif (ordre antéchronologique). */
export function listMeasurementEntries(
  athleteId: string,
  filters: MeasurementListFilters = {},
  page = 1,
): Promise<PaginatedMeasurementEntries> {
  return call(() =>
    api.GET('/api/v1/athletes/{athlete_pk}/body-measurements/', {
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

/** Enregistre une séance (409 `entry_exists` si une séance existe déjà ce jour). */
export function createMeasurementEntry(
  athleteId: string,
  input: MeasurementEntryCreate,
): Promise<MeasurementEntry> {
  return call(() =>
    api.POST('/api/v1/athletes/{athlete_pk}/body-measurements/', {
      params: { path: { athlete_pk: athleteId } },
      body: input,
    }),
  )
}

/**
 * Met à jour une séance. `values` présent = REMPLACEMENT COMPLET des valeurs de
 * la séance (pas de fusion) — le frontend envoie toujours le jeu complet.
 */
export function updateMeasurementEntry(
  athleteId: string,
  entryId: string,
  input: MeasurementEntryUpdate,
): Promise<MeasurementEntry> {
  return call(() =>
    api.PATCH('/api/v1/athletes/{athlete_pk}/body-measurements/{id}/', {
      params: { path: { athlete_pk: athleteId, id: entryId } },
      body: input,
    }),
  )
}

/** Supprime une séance (les valeurs sont supprimées en cascade). */
export function deleteMeasurementEntry(athleteId: string, entryId: string): Promise<void> {
  return callVoid(() =>
    api.DELETE('/api/v1/athletes/{athlete_pk}/body-measurements/{id}/', {
      params: { path: { athlete_pk: athleteId, id: entryId } },
    }),
  )
}

/** Catalogue des points de mesure (données statiques versionnées côté serveur). */
export function listMeasurementSites(athleteId: string): Promise<MeasurementSite[]> {
  return call(() =>
    api.GET('/api/v1/athletes/{athlete_pk}/body-measurements/sites/', {
      params: { path: { athlete_pk: athleteId } },
    }),
  )
}

/** Suivi des mensurations : séries par point (calculs côté serveur). */
export function getMeasurementProgress(athleteId: string): Promise<MeasurementProgress> {
  return call(() =>
    api.GET('/api/v1/athletes/{athlete_pk}/body-measurements/progress/', {
      params: { path: { athlete_pk: athleteId } },
    }),
  )
}
