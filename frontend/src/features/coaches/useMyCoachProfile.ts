import { useQuery } from '@tanstack/react-query'

import { ApiError } from '@/api/client'
import { queryKeys } from '@/api/queryKeys'

import { getMyCoachProfile, type CoachProfile } from './coachApi'

/**
 * Le propre profil coach (F16) : `GET /coaches/me/` est la seule source fiable
 * du rôle « coach » — l'utilisateur a un profil coach utilisable si et seulement
 * si cette requête réussit. Le backend renvoie :
 * - 404 (`not_found`) si le profil n'est pas encore activé ;
 * - 403 (`subscription_required`) s'il n'a pas un abonnement Coach actif.
 * Ce sont deux états stables, pas des erreurs à réessayer (politique globale :
 * pas de retry sur les 4xx).
 */
export function useMyCoachProfile() {
  return useQuery({
    queryKey: queryKeys.coaches.me(),
    queryFn: getMyCoachProfile,
  })
}

/** `true` si l'utilisateur a un profil coach utilisable (état de chargement : `false`). */
export function useIsCoach(): boolean {
  const { data, error } = useMyCoachProfile()
  if (
    error instanceof ApiError &&
    (error.status === 404 || (error.status === 403 && error.code === 'subscription_required'))
  ) {
    return false
  }
  return data !== undefined
}

/** Profil coach chargé, ou `null` (pas de profil / chargement en cours). */
export function useMyCoachProfileData(): CoachProfile | null {
  const { data } = useMyCoachProfile()
  return data ?? null
}
