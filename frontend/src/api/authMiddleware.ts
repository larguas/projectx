import type { Middleware } from 'openapi-fetch'

import { ensureFreshAccessToken, refreshSessionTokens } from '@/features/authentication/refresh'
import { useSessionStore } from '@/features/authentication/sessionStore'

/**
 * Intercepteur d'authentification (F05) :
 * - `onRequest` : ajoute l'en-tête `Authorization` après avoir garanti un
 *   jeton d'accès frais (rafraîchissement anticipé avant expiration) ;
 * - `onResponse` : sur 401, rafraîchit la paire (unique, verrou inter-onglets)
 *   et relance la requête UNE seule fois avec le nouveau jeton.
 *
 * Les endpoints publics `/auth/*` sont exclus (pas de jeton, pas de relance).
 */

function isAuthPath(url: string): boolean {
  try {
    return new URL(url, window.location.origin).pathname.includes('/auth/')
  } catch {
    return false
  }
}

export const authMiddleware: Middleware = {
  async onRequest({ request }) {
    if (isAuthPath(request.url)) return
    const token = await ensureFreshAccessToken()
    if (token) request.headers.set('Authorization', `Bearer ${token}`)
  },

  async onResponse({ request, response }) {
    if (response.status !== 401 || isAuthPath(request.url)) return
    // Jeton expiré en cours de route : rafraîchissement unique puis relance.
    const ok = await refreshSessionTokens(true)
    if (!ok) return // Déconnexion propre déjà déclenchée ; les gardes redirigent.
    const token = useSessionStore.getState().accessToken
    if (!token) return
    const retry = request.clone()
    retry.headers.set('Authorization', `Bearer ${token}`)
    try {
      return await fetch(retry)
    } catch {
      // Échec réseau sur la relance : on rend la réponse d'origine (401),
      // les requêtes TanStack Query réessaieront plus tard.
      return response
    }
  },
}
