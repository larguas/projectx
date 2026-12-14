/**
 * Analyse d'une séance (F11) — client API et hooks TanStack Query.
 *
 * Portage mobile de `frontend/src/features/analytics/analyticsApi.ts` +
 * `hooks.ts`. Convention mobile : client généré (`@/api/client`), helper
 * `call()` qui lève une `ApiError` typée — le code d'erreur stable (ex.
 * `no_run` sur 404) est accessible à l'appelant pour basculer sur l'état vide.
 *
 * Note frontend (conservée) : les opérations `sessions_analytics_run_pin`/
 * `_unpin` existent dans le client généré mais ne sont pas exposées ici —
 * l'UI ne pilote pas l'épingle (le sélecteur d'historique est en lecture
 * seule) ; à brancher si un écran doit épingler/désépingler.
 */

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import { api, ApiError, toApiError } from '@/api/client';
import { queryKeys } from '@/api/queryKeys';

import type { AnalysisRun, ReprocessFormValues, RunCreateRequest, SessionAnalytics } from './types';

type ApiResult<TData> = { data?: TData; error?: unknown; response: Response };

/** Appelle un endpoint et renvoie les données typées. */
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

/**
 * Run « courant » de la séance : le run épinglé s'il y en a un, sinon le plus
 * récent réussi (le backend décide — aucune logique d'épingle côté client).
 * `?run=<id>` pour un run précis. 404 code `no_run` si aucun run réussi.
 */
export function getCurrentRun(sessionId: string, runId?: string): Promise<SessionAnalytics> {
  return call(() =>
    api.GET('/api/v1/sessions/{id}/analytics/', {
      params: { path: { id: sessionId }, query: runId ? { run: runId } : undefined },
    }),
  );
}

/** Historique des runs de la séance (tableau plat, plus récent d'abord). */
export function listRuns(sessionId: string): Promise<AnalysisRun[]> {
  return call(() =>
    api.GET('/api/v1/sessions/{id}/analytics/runs/', { params: { path: { id: sessionId } } }),
  );
}

/**
 * Relance le traitement (201 → nouveau run `pending`, les anciens sont
 * conservés). La séance doit être `completed` (409 `session_not_completed`) ;
 * tout champ moteur inconnu est refusé avant création du run
 * (400 `invalid_params`).
 */
export function createRun(
  sessionId: string,
  params?: Record<string, unknown>,
): Promise<AnalysisRun> {
  const body: RunCreateRequest = params === undefined ? {} : { params };
  return call(() =>
    api.POST('/api/v1/sessions/{id}/analytics/runs/', {
      params: { path: { id: sessionId } },
      body,
    }),
  );
}

/**
 * Run « courant » (épinglé ou dernier réussi ; `runId` pour un run précis).
 * Interrogation régulière (3 s) tant que le statut est `pending`/`running`,
 * sinon arrêt.
 */
export function useCurrentRun(sessionId: string, runId?: string) {
  return useQuery({
    queryKey: queryKeys.sessionAnalytics(sessionId),
    queryFn: () => getCurrentRun(sessionId, runId),
    enabled: Boolean(sessionId),
    refetchInterval: (query) => {
      const status = query.state.data?.status;
      return status === 'pending' || status === 'running' ? 3000 : false;
    },
  });
}

/** Historique des runs de la séance. */
export function useRuns(sessionId: string) {
  return useQuery({
    queryKey: queryKeys.sessionAnalyticsRuns(sessionId),
    queryFn: () => listRuns(sessionId),
    enabled: Boolean(sessionId),
  });
}

/**
 * Relance du traitement. Le formulaire envoie la fenêtre MVC en millisecondes ;
 * la conversion `ms → s` se fait ICI (payload `{ calibration: { window_s } }`)
 * pour que le composant reste agnostique de l'unité attendue par le backend.
 * Succès : `onLaunched(nouvelId)` + invalidation des clés analytics de la séance.
 */
export function useReprocess(sessionId: string, onLaunched: (runId: string) => void) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (values: ReprocessFormValues) =>
      createRun(sessionId, { calibration: { window_s: values.mvcWindowMs / 1000 } }),
    onSuccess: (data) => {
      onLaunched(data.id);
      void queryClient.invalidateQueries({ queryKey: queryKeys.sessionAnalytics(sessionId) });
      void queryClient.invalidateQueries({ queryKey: queryKeys.sessionAnalyticsRuns(sessionId) });
    },
  });
}