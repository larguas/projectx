import { api, ApiError, toApiError } from '@/api/client'

import { refreshSessionTokens, signOutLocal } from './refresh'
import { useSessionStore, type SessionUser } from './sessionStore'
import { clearStoredRefreshToken, getStoredRefreshToken, storeRefreshToken } from './tokenStorage'

type ApiResult<TData> = { data?: TData; error?: unknown; response: Response }

/**
 * Appelle un endpoint et renvoie les données typées.
 * - réponse non 2xx → `ApiError` (enveloppe unique du backend) ;
 * - échec réseau (openapi-fetch relance l'erreur de `fetch`) → `ApiError` 0,
 *   sans jamais exposer l'URL ou le jeton dans le message.
 */
async function call<TData>(fn: () => Promise<ApiResult<TData>>): Promise<TData> {
  let result: ApiResult<TData>
  try {
    result = await fn()
  } catch {
    throw new ApiError(0, { code: 'network_error', message: 'network_error' })
  }
  if (!result.response.ok || result.data === undefined) {
    throw toApiError(result.response.status, result.error)
  }
  return result.data
}

/** Profil de l'utilisateur courant ; met à jour le store de session. */
export function fetchCurrentUser(): Promise<SessionUser> {
  return call(() => api.GET('/api/v1/users/me/')).then((user) => {
    useSessionStore.getState().setUser(user)
    return user
  })
}

export interface RegisterInput {
  email: string
  password: string
  first_name?: string
  last_name?: string
}

/** Connexion : stocke la paire de jetons puis charge le profil. */
export function loginRequest(email: string, password: string): Promise<SessionUser> {
  return call(() => api.POST('/api/v1/auth/login/', { body: { email, password } })).then((pair) => {
    storeRefreshToken(pair.refresh)
    useSessionStore.getState().setAccessToken(pair.access)
    return fetchCurrentUser()
  })
}

/** Inscription : le backend crée le compte (201 + profil) et envoie l'e-mail de vérification. */
export function registerRequest(input: RegisterInput): Promise<SessionUser> {
  return call(() => api.POST('/api/v1/auth/register/', { body: input }))
}

/** Déconnexion : blacklist côté serveur (best effort), puis effacement local + diffusion. */
export async function logoutRequest(): Promise<void> {
  const refresh = getStoredRefreshToken()
  if (refresh) {
    try {
      await call(() => api.POST('/api/v1/auth/logout/', { body: { refresh } }))
    } catch {
      // Best effort : même si la blacklist échoue, on se déconnecte localement.
    }
  }
  signOutLocal()
}

/** Demande de réinitialisation (réponse identique que le compte existe ou non). */
export function forgotPasswordRequest(email: string): Promise<string> {
  return call(() => api.POST('/api/v1/auth/password/forgot/', { body: { email } })).then(
    (message) => message.message,
  )
}

/** Réinitialisation avec le lien d'e-mail (`uid` + `token`, usage unique). */
export function resetPasswordRequest(uid: string, token: string, newPassword: string): Promise<string> {
  return call(() =>
    api.POST('/api/v1/auth/password/reset/', { body: { uid, token, new_password: newPassword } }),
  ).then((message) => message.message)
}

/** Vérification d'adresse avec le jeton signé de l'e-mail (usage unique). */
export function verifyEmailRequest(token: string): Promise<string> {
  return call(() => api.POST('/api/v1/auth/email/verify/', { body: { token } })).then(
    (message) => message.message,
  )
}

/** Renvoi de l'e-mail de vérification (throttlé côté backend : 3/min). */
export function resendVerificationRequest(email: string): Promise<string> {
  return call(() => api.POST('/api/v1/auth/email/resend/', { body: { email } })).then(
    (message) => message.message,
  )
}

let restorePromise: Promise<void> | null = null

/**
 * Restauration de session au chargement de l'application :
 * le jeton d'accès n'étant pas persisté, on rafraîchit la paire avec le
 * refresh token stocké, puis on charge le profil. En cas d'échec, la session
 * est effacée proprement (l'utilisateur se reconnecte).
 */
export function restoreSession(): Promise<void> {
  restorePromise ??= (async () => {
    if (!getStoredRefreshToken()) return
    const ok = await refreshSessionTokens(true)
    if (!ok) return // Déjà effacé par le rafraîchissement.
    try {
      await fetchCurrentUser()
    } catch {
      clearStoredRefreshToken()
      signOutLocal()
    }
  })()
  return restorePromise
}
