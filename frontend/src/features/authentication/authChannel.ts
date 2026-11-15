/**
 * Diffusion d'événements d'authentification entre onglets (BroadcastChannel).
 *
 * - `tokens-updated` : un onglet a rafraîchi la paire ; les autres adoptent le
 *   nouveau jeton d'accès en mémoire (le leur reste valide jusqu'à son `exp`,
 *   mais on évite de prolonger inutilement une session tournante).
 * - `signed-out` : déconnexion dans un onglet → les autres effacent leur
 *   session locale ; les gardes de routes redirigent vers `/login`.
 *
 * Si `BroadcastChannel` est indisponible, l'adaptateur devient inerte :
 * chaque onglet gère alors sa propre session (comportement dégradé correct).
 */
export type AuthEvent = { type: 'tokens-updated'; access: string } | { type: 'signed-out' }

type Listener = (event: AuthEvent) => void

const CHANNEL_NAME = 'emg-auth'
const listeners = new Set<Listener>()

let channel: BroadcastChannel | null = null
if (typeof BroadcastChannel !== 'undefined') {
  channel = new BroadcastChannel(CHANNEL_NAME)
  channel.onmessage = (event: MessageEvent) => {
    const data = event.data as AuthEvent | null
    if (!data || typeof data !== 'object' || !('type' in data)) return
    for (const listener of [...listeners]) listener(data)
  }
}

export function postAuthEvent(event: AuthEvent): void {
  channel?.postMessage(event)
}

/** S'abonne aux événements des autres onglets ; renvoie la fonction de désabonnement. */
export function onAuthEvent(listener: Listener): () => void {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}
