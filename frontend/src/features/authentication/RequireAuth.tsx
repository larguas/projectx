import type { ReactNode } from 'react'
import { Navigate, useLocation } from 'react-router'

import { loginUrlWithNext } from './safeNext'
import { useAuth } from './useAuth'

/**
 * Garde des routes protégées (F05) : sans session, redirige vers
 * `/login?next=…` avec une destination validée (chemins internes uniquement).
 */
export function RequireAuth({ children }: { children: ReactNode }) {
  const { status } = useAuth()
  const location = useLocation()

  // Pendant la restauration, `SessionGate` affiche l'écran de chargement ;
  // on ne rend rien ici pour éviter un clignotement de redirection.
  if (status === 'restoring') return null
  if (status !== 'authenticated') {
    return <Navigate to={loginUrlWithNext(location.pathname + location.search)} replace />
  }

  return <>{children}</>
}
