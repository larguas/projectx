/**
 * F14 — Client des endpoints de comparaison, progression et équilibre G/D.
 *
 * Feature 09 : `GET /athletes/{id}/comparability/?a=&b=` (niveau de comparabilité
 * des setups + statut des calibrations + caveats stables).
 * Feature 12 : `GET /athletes/{id}/progress/` (un point par séance terminée et
 * analysée) et `GET /athletes/{id}/balance/` (moyennes G/D par muscle, conditions
 * de mesure toujours renvoyées).
 *
 * Même convention que `athleteApi.ts` : client généré + helper `call()` qui lève
 * une `ApiError` typée (codes stables `invalid_criteria`, `not_found`, …).
 */

import { api, ApiError, toApiError } from '@/api/client'
import type { components, operations } from '@/api/schema'

type Comparability = components['schemas']['Comparability']
type AthleteProgress = components['schemas']['AthleteProgress']
type AthleteBalance = components['schemas']['AthleteBalance']

/** Indicateur de progression (ids backend, mêmes valeurs que la synthèse). */
export type ProgressMetricParam = NonNullable<
  operations['athletes_progress']['parameters']['query']
>['metric']
/** Indicateur d'équilibre G/D (mêmes identifiants). */
export type BalanceMetricParam = NonNullable<
  operations['athletes_balance']['parameters']['query']
>['metric']

/** Filtres de progression (paramètres réels du backend). */
export interface ProgressQuery {
  metric?: ProgressMetricParam
  /** UUID d'exercice filtrant. */
  exercise?: string
  /** Borne basse de période (date ISO `YYYY-MM-DD`). */
  from?: string
  /** Borne haute de période (date ISO `YYYY-MM-DD`). */
  to?: string
}

/** Filtres d'équilibre G/D (paramètres réels du backend). */
export interface BalanceQuery {
  metric?: BalanceMetricParam
  /** Code d'un groupe musculaire filtrant. */
  group?: string
  from?: string
  to?: string
}

type ApiResult<TData> = { data?: TData; error?: unknown; response: Response }

/** Appelle un endpoint et renvoie les données typées (même convention que `athleteApi`). */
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

/**
 * Comparabilité de deux séances du même sportif (feature 09). `setup_comparison`
 * est un dictionnaire libre dans le schéma (`{level, reasons}`) : l'affinage en
 * type sûr se fait dans `mapping.ts` (`toComparabilityView`). 404 `not_found`
 * si l'une des séances n'est pas visible pour ce sportif.
 */
export function getComparability(
  athleteId: string,
  sessionA: string,
  sessionB: string,
): Promise<Comparability> {
  return call(() =>
    api.GET('/api/v1/athletes/{athlete_pk}/comparability/', {
      params: { path: { athlete_pk: athleteId }, query: { a: sessionA, b: sessionB } },
    }),
  )
}

/**
 * Progression d'un indicateur (feature 12) : un point par séance terminée de la
 * période ayant un run réussi courant et une valeur calculable, tri chronologique
 * croissant. `baseline` : la plus ancienne séance analysée par défaut (épinglable
 * via le paramètre). Erreurs stables : `invalid_criteria` (400), `not_found` (404).
 */
export function getProgress(
  athleteId: string,
  query: ProgressQuery = {},
): Promise<AthleteProgress> {
  return call(() =>
    api.GET('/api/v1/athletes/{athlete_pk}/progress/', {
      params: { path: { athlete_pk: athleteId }, query },
    }),
  )
}

/**
 * Équilibre gauche/droite (feature 12) : moyennes par muscle et par côté sur la
 * période (défaut : 30 derniers jours), conditions de mesure TOUJOURS renvoyées
 * (`conditions`) + `comparable` + caveats stables. Sans placement détaillé ET
 * calibration MVC applicables pour les deux côtés, le frontend présente les
 * réserves et ne formule aucune conclusion.
 */
export function getBalance(athleteId: string, query: BalanceQuery = {}): Promise<AthleteBalance> {
  return call(() =>
    api.GET('/api/v1/athletes/{athlete_pk}/balance/', {
      params: { path: { athlete_pk: athleteId }, query },
    }),
  )
}

export type { Comparability, AthleteProgress, AthleteBalance }
