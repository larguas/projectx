import { useIsCoach } from '@/features/coaches/useMyCoachProfile'

import { visibleNavItems, type NavItem } from './nav'

/**
 * Entrées de navigation visibles pour l'utilisateur courant (F16) : routes
 * existantes + filtrage par rôle (l'entrée « Coach » n'apparaît que pour un
 * utilisateur ayant un profil coach activé).
 */
export function useVisibleNavItems(): ReadonlyArray<NavItem & { path: string }> {
  const isCoach = useIsCoach()
  return visibleNavItems(isCoach)
}
