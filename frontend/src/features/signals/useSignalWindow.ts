/**
 * F12 — Hook TanStack Query de la fenêtre de signaux (feature 09 backend).
 *
 * Une requête par fenêtre/résolution : clé `queryKeys.signals.window` avec bornes
 * arrondies à la milliseconde (le jitter du zoom ne crée pas d'entrées de cache en
 * vrac). Anti-rebond : debounce interne sur `window` (150 ms par défaut). L'annulation
 * de la requête en cours quand la clé change est gérée par TanStack Query — le
 * `signal` du queryFn est transmis au client, sans gestion manuelle. Le retry 4xx
 * suit la politique globale de l'app (`createQueryClient`).
 */

import { keepPreviousData, useQuery, type UseQueryResult } from '@tanstack/react-query'
import { useEffect, useState } from 'react'

import { queryKeys } from '@/api/queryKeys'

import { getSessionSignals } from './signalsApi'
import type { SessionSignals, SignalWindow } from './types'

/** Délai d'anti-rebond par défaut avant de requêter après le dernier changement. */
const DEFAULT_DEBOUNCE_MS = 150

/** Valeur stabilisée après un délai sans changement (anti-rebond réutilisable). */
export function useDebouncedValue<T>(value: T, delayMs: number): T {
  const [debounced, setDebounced] = useState(value)
  useEffect(() => {
    const id = window.setTimeout(() => setDebounced(value), delayMs)
    return () => window.clearTimeout(id)
  }, [value, delayMs])
  return debounced
}

/** Bornes arrondies à la milliseconde : clé de cache stable pour un zoom qui oscille. */
export function roundWindow(window: SignalWindow): SignalWindow {
  const round = (seconds: number): number => Math.round(seconds * 1000) / 1000
  return { startS: round(window.startS), endS: round(window.endS) }
}

export interface UseSignalWindowOptions {
  /** Délai d'anti-rebond en ms (défaut 150). */
  debounceMs?: number
  /**
   * Intervalle de revalidation (ms) ou `false`. Utilisé comme REPLI quand le
   * WebSocket de séance est indisponible : en temps réel, les événements
   * `ingestion.progress` / `session.status_changed` invalident la requête
   * (≤ 4/s via le throttle) — pas de polling inutile (mirror de
   * `SessionProgressBanner`).
   */
  refetchInterval?: number | false
}

/**
 * Séries décimées de la fenêtre visible. `window = null` (onglet non prêt) → requête
 * désactivée. `maxPoints ≈ 2 × largeur en pixels`, calculé par l'appelant.
 */
export function useSignalWindow(
  sessionId: string,
  window: SignalWindow | null,
  maxPoints: number,
  options: UseSignalWindowOptions = {},
): UseQueryResult<SessionSignals> {
  const debounceMs = options.debounceMs ?? DEFAULT_DEBOUNCE_MS
  const refetchInterval = options.refetchInterval ?? false
  const debouncedWindow = useDebouncedValue(window, debounceMs)
  const rounded = debouncedWindow === null ? null : roundWindow(debouncedWindow)

  return useQuery({
    // Fenêtre `null` : clé stable de repli (requête désactivée, jamais utilisée).
    queryKey:
      rounded !== null
        ? queryKeys.signals.window(sessionId, rounded.startS, rounded.endS, maxPoints)
        : ([...queryKeys.signals.all, sessionId, 'window', 'idle'] as const),
    queryFn: ({ signal }) =>
      getSessionSignals(
        sessionId,
        // `enabled` garantit la non-nullité ; le repli n'est jamais atteint.
        { start: rounded?.startS ?? 0, end: rounded?.endS ?? 0, maxPoints },
        signal,
      ),
    enabled: Boolean(sessionId) && rounded !== null,
    // Chargement progressif : un zoom conserve les données précédentes (jamais de
    // retour à zéro) ; l'indicateur de rafraîchissement est `isFetching`.
    placeholderData: keepPreviousData,
    refetchInterval,
  })
}
