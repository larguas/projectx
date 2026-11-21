/**
 * F11 — Hooks TanStack Query de l'onglet « Analyse » (feature 09 backend).
 *
 * Clés centralisées dans `src/api/queryKeys.ts` (`analytics.current`, `analytics.runs`).
 */

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'

import { queryKeys } from '@/api/queryKeys'

import { createRun, getCurrentRun, listRuns } from './analyticsApi'
import type { ReprocessFormValues } from './types'

/**
 * Run « courant » de la séance (épinglé ou dernier réussi ; `runId` pour un run précis).
 * Interrogation régulière (3 s) tant que le status est `pending`/`running`, sinon arrêt.
 */
export function useCurrentRun(sessionId: string, runId?: string) {
  return useQuery({
    queryKey: queryKeys.analytics.current(sessionId, runId),
    queryFn: () => getCurrentRun(sessionId, runId),
    enabled: Boolean(sessionId),
    refetchInterval: (query) => {
      const status = query.state.data?.status
      return status === 'pending' || status === 'running' ? 3000 : false
    },
  })
}

/** Historique des runs de la séance. */
export function useRuns(sessionId: string) {
  return useQuery({
    queryKey: queryKeys.analytics.runs(sessionId),
    queryFn: () => listRuns(sessionId),
    enabled: Boolean(sessionId),
  })
}

/**
 * Relance du traitement. Le formulaire envoie la fenêtre MVC en millisecondes ;
 * la conversion `ms → s` se fait ICI (payload `{ calibration: { window_s } }`) pour
 * que le composant reste agnostique de l'unité attendue par le backend.
 * Succès : `onLaunched(nouvelId)` + invalidation des clés analytics de la séance.
 */
export function useReprocess(sessionId: string, onLaunched: (runId: string) => void) {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (values: ReprocessFormValues) =>
      createRun(sessionId, { calibration: { window_s: values.mvcWindowMs / 1000 } }),
    onSuccess: (data) => {
      onLaunched(data.id)
      void queryClient.invalidateQueries({ queryKey: queryKeys.analytics.current(sessionId) })
      void queryClient.invalidateQueries({ queryKey: queryKeys.analytics.runs(sessionId) })
    },
  })
}
