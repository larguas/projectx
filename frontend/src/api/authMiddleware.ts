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
 * Sont exclus (pas de jeton, pas de relance) les endpoints réellement publics
 * (`AllowAny` côté backend). Attention : certains chemins sous `/auth/*` sont
 * authentifiés (`device/approve`, `clients`, `password/change`, `logout`) —
 * une exclusion par préfixe les priverait du jeton (401 en production).
 */

/** Chemins publics de l'authentification, d'après le backend (`AllowAny`). */
const PUBLIC_AUTH_PATHS = [
  // Plans publics (F19) : la vitrine et /pricing lisent la liste sans session.
  '/api/v1/plans/',
  '/api/v1/auth/login/',
  '/api/v1/auth/register/',
  '/api/v1/auth/refresh/',
  '/api/v1/auth/password/forgot/',
  '/api/v1/auth/password/reset/',
  '/api/v1/auth/email/verify/',
  '/api/v1/auth/email/resend/',
  '/api/v1/auth/device/code/',
  '/api/v1/auth/device/token/',
] as const

function isPublicAuthPath(url: string): boolean {
  try {
    const pathname = new URL(url, window.location.origin).pathname
    return (PUBLIC_AUTH_PATHS as readonly string[]).includes(pathname)
  } catch {
    return false
  }
}

export const authMiddleware: Middleware = {
  async onRequest({ request }) {
    if (isPublicAuthPath(request.url)) return
    const token = await ensureFreshAccessToken()
    if (token) request.headers.set('Authorization', `Bearer ${token}`)
  },

  async onResponse({ request, response }) {
    if (response.status !== 401 || isPublicAuthPath(request.url)) return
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
