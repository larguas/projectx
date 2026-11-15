import type { ReactNode } from 'react'
import { Navigate } from 'react-router'

import { useAuth } from './useAuth'

/**
 * Garde des pages d'authentification (F05) : un utilisateur déjà connecté
 * est renvoyé dans l'application au lieu de revoir la page de connexion.
 */
export function RedirectIfAuth({ children }: { children: ReactNode }) {
  const { status } = useAuth()

  if (status === 'restoring') return null
  if (status === 'authenticated') return <Navigate to="/app" replace />

  return <>{children}</>
}
