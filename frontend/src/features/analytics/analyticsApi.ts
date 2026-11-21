/**
 * F11 — Client de la feature 09 backend (analyse d'une séance).
 *
 * Même convention que `sessionApi.ts` : client généré (`@/api/client`), helper
 * `call()` qui lève une `ApiError` typée — le code d'erreur stable (ex. `no_run`
 * sur 404) est donc accessible à l'appelant pour basculer sur l'état vide.
 */

import { api, ApiError, toApiError } from '@/api/client'

import type { AnalysisRun, RunCreateRequest, SessionAnalytics } from './types'

type ApiResult<TData> = { data?: TData; error?: unknown; response: Response }

/** Appelle un endpoint et renvoie les données typées (convention `sessionApi`). */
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
 * Run « courant » de la séance : le run épinglé s'il y en a un, sinon le plus récent
 * réussi (le backend décide — aucune logique d'épingle côté client). `?run=<id>`
 * pour un run précis. 404 code `no_run` si aucun run réussi.
 *
 * Renvoie `SessionAnalytics` : le run + ses caveats à la racine (déclarés dans le
 * schéma généré). L'épinglage/désépinglage (`POST`/`DELETE …/runs/{run_id}/pin/`,
 * opérations `sessions_analytics_run_pin`/`_unpin`) existe dans le client généré
 * mais n'est pas exposé ici : l'UI F11 ne pilote pas l'épingle (le sélecteur d'historique
 * est en lecture seule). À brancher si un écran doit épingler/désépingler.
 */
export function getCurrentRun(sessionId: string, runId?: string): Promise<SessionAnalytics> {
  return call(() =>
    api.GET('/api/v1/sessions/{id}/analytics/', {
      params: { path: { id: sessionId }, query: runId ? { run: runId } : undefined },
    }),
  )
}

/** Historique des runs de la séance (tableau plat, plus récent d'abord). */
export function listRuns(sessionId: string): Promise<AnalysisRun[]> {
  return call(() =>
    api.GET('/api/v1/sessions/{id}/analytics/runs/', { params: { path: { id: sessionId } } }),
  )
}

/**
 * Relance le traitement (201 → nouveau run `pending`, les anciens sont conservés).
 * La séance doit être `completed` (409 `session_not_completed`) ; tout champ moteur
 * inconnu est refusé avant création du run (400 `invalid_params`).
 */
export function createRun(
  sessionId: string,
  params?: Record<string, unknown>,
): Promise<AnalysisRun> {
  const body: RunCreateRequest = params === undefined ? {} : { params }
  return call(() =>
    api.POST('/api/v1/sessions/{id}/analytics/runs/', {
      params: { path: { id: sessionId } },
      body,
    }),
  )
}
