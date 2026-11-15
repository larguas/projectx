import { useCallback, useEffect, useState } from 'react'

import {
  loginRequest,
  logoutRequest,
  registerRequest,
  restoreSession,
  type RegisterInput,
} from './authApi'
import { onAuthEvent } from './authChannel'
import { getStoredRefreshToken } from './tokenStorage'
import { useSessionStore, type SessionUser } from './sessionStore'

/** Profil de la session (ré-export : `useAuth` est l'entrée unique du domaine). */
export type { SessionUser }

/** État de la session du point de vue de l'interface. */
export type AuthStatus = 'restoring' | 'authenticated' | 'anonymous'

export interface UseAuthResult {
  status: AuthStatus
  user: SessionUser | null
  /** `true` si le profil courant a un e-mail vérifié (partage/export débloqués). */
  isEmailVerified: boolean
  login: (email: string, password: string) => Promise<SessionUser>
  register: (input: RegisterInput) => Promise<SessionUser>
  logout: () => Promise<void>
}

/**
 * Point d'entrée React de la session (F05).
 *
 * - au montage, restaure la session si un refresh token est stocké
 *   (`restoreSession` est singleton : un seul appel réseau pour l'app) ;
 * - suit les événements des autres onglets : `signed-out` efface la session
 *   locale (les gardes redirigent vers `/login`), `tokens-updated` adopte le
 *   jeton d'accès fraîchement tourné ;
 * - expose `login` / `register` / `logout` (le store est mis à jour par les
 *   services, l'état dérivé suit automatiquement).
 */
export function useAuth(): UseAuthResult {
  const accessToken = useSessionStore((s) => s.accessToken)
  const user = useSessionStore((s) => s.user)
  // La restauration ne concerne que les onglets qui ont un refresh token stocké.
  const [restoring, setRestoring] = useState(() => getStoredRefreshToken() !== null)

  useEffect(() => {
    if (!restoring) return
    let cancelled = false
    void restoreSession().finally(() => {
      if (!cancelled) setRestoring(false)
    })
    return () => {
      cancelled = true
    }
  }, [restoring])

  useEffect(
    () =>
      onAuthEvent((event) => {
        const store = useSessionStore.getState()
        if (event.type === 'signed-out') store.clear()
        else store.setAccessToken(event.access)
      }),
    [],
  )

  const login = useCallback((email: string, password: string) => loginRequest(email, password), [])
  const register = useCallback((input: RegisterInput) => registerRequest(input), [])
  const logout = useCallback(() => logoutRequest(), [])

  return {
    status: restoring ? 'restoring' : accessToken && user ? 'authenticated' : 'anonymous',
    user,
    isEmailVerified: user?.email_verified_at != null,
    login,
    register,
    logout,
  }
}
