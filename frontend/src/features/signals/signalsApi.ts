/**
 * F12 — Client de la feature 09 backend (séries décimées d'une fenêtre de séance).
 *
 * Même convention que `analyticsApi.ts` : client généré (`@/api/client`), helper
 * `call()` local qui lève une `ApiError` typée. La réponse est typée dans le
 * schéma généré (`SessionSignals`) : elle est convertie via `toSessionSignals`
 * (snake_case → camelCase) avant d'être renvoyée.
 */

import { api, ApiError, toApiError } from '@/api/client'

import { toSessionSignals } from './mapping'
import type { SessionSignals } from './types'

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

/** Paramètres de fenêtre (secondes depuis le début de la séance). */
export interface SignalWindowParams {
  /** Borne basse (secondes). */
  start?: number
  /** Borne haute (secondes). */
  end?: number
  /** Nombre de buckets (plafonné côté serveur). */
  maxPoints?: number
}

/**
 * Séries décimées d'une fenêtre (`GET /sessions/{id}/signals/`) : tous les canaux
 * de la séance en une fois (le paramètre `channel` n'est pas utilisé).
 * Consultable pendant l'enregistrement (`recording` — données déjà ingérées,
 * correction 23) ; 409 code `session_not_completed` pour une séance sans
 * enregistrement exploitable (`created`, `cancelled`, `failed`).
 *
 * Les valeurs `undefined` ne sont pas sérialisées dans la query (comportement
 * openapi-fetch) ; `signal` est transmis à `fetch` pour l'annulation par TanStack
 * Query (une requête annulée remonte en `ApiError.network()`, comme tout échec
 * réseau).
 */
export function getSessionSignals(
  sessionId: string,
  params: SignalWindowParams = {},
  signal?: AbortSignal,
): Promise<SessionSignals> {
  return call(() =>
    api.GET('/api/v1/sessions/{id}/signals/', {
      params: {
        path: { id: sessionId },
        query: { start: params.start, end: params.end, max_points: params.maxPoints },
      },
      signal,
    }),
  ).then(toSessionSignals)
}
