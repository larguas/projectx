/**
 * F18 — Hook `useSessionEvents` : connexion temps réel à la room de la séance.
 *
 * - gère le socket (reconnexion, heartbeat, ré-authentification sur changement
 *   de jeton) ;
 * - route les événements vers les invalidations TanStack Query (limitées à
 *   4/s) ;
 * - retourne l'état de la connexion pour le bandeau de progression.
 */

import { useEffect, useRef, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'

import { useSessionStore } from '@/features/authentication/sessionStore'
import { onAuthEvent } from '@/features/authentication/authChannel'
import { invalidateForEvent } from './events'
import { createThrottle } from './throttle'
import { RealtimeConnection } from './connection'
import { isSessionEvent, type RealtimeEvent, type RealtimeStatus, type SessionEvent } from './types'

/** État retourné par `useSessionEvents`. */
export interface UseSessionEventsResult {
  status: RealtimeStatus
  /** `true` quand la connexion est impossible — le repli HTTP doit s'enclencher. */
  fallbackActive: boolean
  /** Dernier événement métier reçu (null avant réception) — pour les compteurs en direct. */
  lastEvent: SessionEvent | null
}

/**
 * Connexion WebSocket à la room `session-{id}` de la séance courante (route `/ws/sessions/{id}/`).
 * Retourne le statut de connexion — l'appelant peut déclencher le repli
 * par interrogation périodique (`refetchInterval`) quand `fallbackActive`.
 */
export function useSessionEvents(sessionId: string | undefined): UseSessionEventsResult {
  const queryClient = useQueryClient()
  const accessToken = useSessionStore((s) => s.accessToken)
  const [status, setStatus] = useState<RealtimeStatus>('closed')
  const [fallbackActive, setFallbackActive] = useState(false)
  const [lastEvent, setLastEvent] = useState<SessionEvent | null>(null)
  // Dernier jeton pour détecter le rafraîchissement — la reconnexion doit
  // être faite avec le NOUVEAU jeton, pas avec l'ancien closure.
  const connectionRef = useRef<RealtimeConnection | null>(null)

  useEffect(() => {
    setLastEvent(null)
    if (!sessionId || !accessToken) {
      setStatus('closed')
      setFallbackActive(false)
      connectionRef.current = null
      return
    }

    const throttle = createThrottle(
      (event: RealtimeEvent) => invalidateForEvent(queryClient, event),
      4,
    )

    const connection = new RealtimeConnection({
      path: `/sessions/${sessionId}/`,
      getToken: () => useSessionStore.getState().accessToken,
      onEvent: (event) => {
        if (isSessionEvent(event)) setLastEvent(event)
        throttle(event)
      },
      onStatus: (next) => {
        setStatus(next)
        setFallbackActive(next === 'unavailable')
      },
      onUnavailable: () => setFallbackActive(true),
    })
    connectionRef.current = connection
    connection.connect()

    const unsubscribe = onAuthEvent((event) => {
      if (event.type === 'tokens-updated') {
        connection.reconnectWith(event.access)
      } else if (event.type === 'signed-out') {
        connection.handleSessionEnded()
      }
    })

    return () => {
      unsubscribe()
      connection.disconnect()
      connectionRef.current = null
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sessionId, accessToken])

  return { status, fallbackActive, lastEvent }
}
