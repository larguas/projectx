import { ApiError, api } from '@/api/client'
import { reportNetworkError } from '@/api/errorToasts'

import { postAuthEvent } from './authChannel'
import { getJwtExp } from './jwt'
import { useSessionStore } from './sessionStore'
import { clearStoredRefreshToken, getStoredRefreshToken, storeRefreshToken } from './tokenStorage'

const REFRESH_LOCK_NAME = 'emg-auth-refresh'

/** On rafraîchit dès que le jeton d'accès a moins d'une minute de vie restante. */
const REFRESH_MARGIN_MS = 60_000

let inflight: Promise<boolean> | null = null

function isAccessTokenFresh(token: string): boolean {
  const exp = getJwtExp(token)
  // `exp` illisible : on fait confiance au jeton, un 401 déclenchera le rafraîchissement.
  if (exp === null) return true
  return exp * 1000 - Date.now() > REFRESH_MARGIN_MS
}

/** Déconnexion propre : efface le stockage persistant, la session locale et prévient les autres onglets. */
export function signOutLocal(): void {
  clearStoredRefreshToken()
  useSessionStore.getState().clear()
  // Le flag de fermeture de la modale de consentement (F20) est propre à la
  // session du compte : il ne doit pas survivre à la déconnexion.
  try {
    window.sessionStorage.removeItem('emg.consent-modal.dismissed')
  } catch {
    // Mémoire indisponible : rien à effacer.
  }
  postAuthEvent({ type: 'signed-out' })
}

/**
 * Rafraîchit la paire de jetons, une seule fois à la fois :
 * - deduplication en mémoire dans l'onglet (`inflight`) ;
 * - verrou `navigator.locks` partagé entre onglets (le premier arrivé rafraîchit,
 *   les autres attendent puis relisent le refresh token déjà tourné) ;
 * - repli sans verrou si la Web Locks API est indisponible.
 *
 * Retourne `true` si un jeton d'accès frais est disponible dans le store.
 */
export function refreshSessionTokens(force = false): Promise<boolean> {
  if (!force) {
    const current = useSessionStore.getState().accessToken
    if (current && isAccessTokenFresh(current)) return Promise.resolve(true)
  }
  if (inflight) return inflight

  const run = async (): Promise<boolean> => {
    // Relire le refresh token DANS le verrou : un autre onglet peut l'avoir tourné.
    const refresh = getStoredRefreshToken()
    if (!refresh) {
      useSessionStore.getState().clear()
      return false
    }
    try {
      const result = await api.POST('/api/v1/auth/refresh/', { body: { refresh } })
      if (result.response.ok && result.data) {
        // Rotation backend : le nouveau refresh remplace l'ancien immédiatement.
        storeRefreshToken(result.data.refresh)
        useSessionStore.getState().setAccessToken(result.data.access)
        postAuthEvent({ type: 'tokens-updated', access: result.data.access })
        return true
      }
    } catch {
      // Échec réseau pendant le rafraîchissement : on ne détruit pas la session,
      // le jeton de rafraîchissement reste valable (7 jours). L'échec est
      // systémique (aucune réponse reçue) : signalé par un toast global.
      reportNetworkError(ApiError.network())
      return false
    }
    signOutLocal()
    return false
  }

  const locked =
    typeof navigator !== 'undefined' && 'locks' in navigator
      ? navigator.locks.request(REFRESH_LOCK_NAME, run).then((result) => result)
      : run()
  const pending = locked.finally(() => {
    inflight = null
  })
  inflight = pending
  return pending
}

/**
 * Garantit un jeton d'accès utilisable pour une requête entrante :
 * - renvoie le jeton courant s'il est encore frais (chemin rapide, sans réseau) ;
 * - sinon déclenche le rafraîchissement unique et renvoie le nouveau jeton ;
 * - renvoie `null` s'il n'y a aucune session (visiteur anonyme).
 */
export async function ensureFreshAccessToken(): Promise<string | null> {
  const current = useSessionStore.getState().accessToken
  if (current && isAccessTokenFresh(current)) return current
  const ok = await refreshSessionTokens(true)
  return ok ? useSessionStore.getState().accessToken : null
}
