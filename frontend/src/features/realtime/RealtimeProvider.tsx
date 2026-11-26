/**
 * F18 — Provider temps réel de l'application.
 *
 * Capte la connexion WebSocket unique de l'app (route `/ws/notifications/`) :
 * - route les événements vers les invalidations de requêtes (avec limitation
 *   de fréquence, voir `createThrottle`) ;
 * - affiche un toast discret pour les événements importants (analyse terminée,
 *   partage reçu/révoqué — la notification créée côté backend est la seule
 *   source, donc un seul toast par évènement) ;
 * - expose l'état de connexion (`connected` / `connecting` / `unavailable` /
 *   `closed`) et le repli par interrogation périodique (`fallbackActive`).
 *
 * La connexion est ré-ouverte quand le jeton est renouvelé (BroadcastChannel
 * `tokens-updated`) et fermée proprement à la déconnexion (`signed-out`).
 */

import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'

import { useSessionStore } from '@/features/authentication/sessionStore'
import { onAuthEvent } from '@/features/authentication/authChannel'
import { useCrossTabInvalidation } from './crossTab'
import { invalidateForEvent } from './events'
import { createThrottle } from './throttle'
import { RealtimeConnection } from './connection'
import { isUserEvent, type RealtimeEvent, type RealtimeStatus } from './types'

interface RealtimeContextValue {
  status: RealtimeStatus
  /** `true` quand le WebSocket est impossible — le repli HTTP est actif. */
  fallbackActive: boolean
}

const RealtimeContext = createContext<RealtimeContextValue>({
  status: 'closed',
  fallbackActive: false,
})

export function useRealtimeStatus(): RealtimeContextValue {
  return useContext(RealtimeContext)
}

export function RealtimeProvider({ children }: { children: ReactNode }) {
  const queryClient = useQueryClient()
  const accessToken = useSessionStore((s) => s.accessToken)
  const [status, setStatus] = useState<RealtimeStatus>('closed')
  const [fallbackActive, setFallbackActive] = useState(false)

  // Invalidation inter-onglets (mutations locales — ex. marquer comme lu).
  useCrossTabInvalidation()

  useEffect(() => {
    // Pas de session sans jeton : aucune connexion à ouvrir.
    if (!accessToken) {
      setStatus('closed')
      setFallbackActive(false)
      return
    }

    const throttle = createThrottle(
      (event: RealtimeEvent) => invalidateForEvent(queryClient, event),
      4,
    )

    const connection = new RealtimeConnection({
      path: '/notifications/',
      getToken: () => useSessionStore.getState().accessToken,
      onEvent: (event) => {
        throttle(event)
        // Toast discret pour les notifications (analyse terminée, partage reçu…).
        // Le contenu vient de la notification créée, pas d'un mapping local.
        if (isUserEvent(event) && event.type === 'notification.created' && event.notification) {
          const message = event.notification.title || event.notification.message
          if (message) {
            toast(message)
          }
        }
      },
      onStatus: (next) => {
        setStatus(next)
        setFallbackActive(next === 'unavailable')
      },
      onUnavailable: () => setFallbackActive(true),
    })

    connection.connect()

    const unsubscribe = onAuthEvent((event) => {
      if (event.type === 'tokens-updated') {
        // Nouveau jeton : on régénère proprement la connexion avec lui.
        connection.reconnectWith(event.access)
      } else if (event.type === 'signed-out') {
        connection.handleSessionEnded()
        setStatus('closed')
        setFallbackActive(false)
      }
    })

    return () => {
      unsubscribe()
      connection.disconnect()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [accessToken])

  const value = useMemo(() => ({ status, fallbackActive }), [status, fallbackActive])

  return <RealtimeContext.Provider value={value}>{children}</RealtimeContext.Provider>
}
