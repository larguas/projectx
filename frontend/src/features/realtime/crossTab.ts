/**
 * Invalidation inter-onglets (F18).
 *
 * La connexion WebSocket couvre les changements côté serveur (les événements
 * atteignent chaque onglet via sa propre connexion). Ce canal couvre les
 * actions LOCALES (ex. marquer une notification comme lue) : une mutation
 * réussie dans un onglet annonce aux autres l'invalidation des requêtes.
 *
 * `BroadcastChannel` ne livre PAS le message à l'émetteur — ce n'est pas un
 * problème : l'onglet émetteur invalide localement lui-même (dans les hooks de
 * mutation) et broadcast aux autres.
 *
 * Sans `BroadcastChannel`, le module devient inerte (comportement dégradé
 * correct : chaque onglet se rafraîchit après navigation ou refetch).
 */

import { useEffect } from 'react'
import { useQueryClient } from '@tanstack/react-query'

const CHANNEL_NAME = 'emg-invalidate'

interface InvalidateMessage {
  type: 'invalidate'
  keys: readonly (readonly unknown[])[]
}

let channel: BroadcastChannel | null = null

function getChannel(): BroadcastChannel | null {
  if (typeof BroadcastChannel === 'undefined') return null
  if (!channel) {
    channel = new BroadcastChannel(CHANNEL_NAME)
  }
  return channel
}

/** Annonce à tous les onglets (sauf celui qui appelle) l'invalidation des clés. */
export function postInvalidation(keys: readonly (readonly unknown[])[]): void {
  const ch = getChannel()
  if (!ch || keys.length === 0) return
  const message: InvalidateMessage = { type: 'invalidate', keys }
  ch.postMessage(message)
}

/** Invalide les requêtes reçues via les autres onglets. Montage global (app). */
export function useCrossTabInvalidation(): void {
  const queryClient = useQueryClient()

  useEffect(() => {
    const ch = getChannel()
    if (!ch) return

    const handler = (event: MessageEvent) => {
      const data = event.data as InvalidateMessage | null
      if (!data || typeof data !== 'object' || data.type !== 'invalidate') return
      if (!Array.isArray(data.keys)) return
      for (const key of data.keys) {
        if (!Array.isArray(key) || key.length === 0) continue
        void queryClient.invalidateQueries({ queryKey: key })
      }
    }

    ch.addEventListener('message', handler)
    return () => ch.removeEventListener('message', handler)
  }, [queryClient])
}
