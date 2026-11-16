import { useQuery } from '@tanstack/react-query'

import { queryKeys } from '@/api/queryKeys'
import { listGrants, type Grant } from '@/features/sharing/grantsApi'
import { hasWriteAccess } from '@/features/sharing/scopes'
import { useActiveAthleteStore } from '@/stores/activeAthleteStore'

import { findOwnProfile } from './athleteApi'
import { useAuthorizedAthletes } from './useAuthorizedAthletes'

export interface AthleteAccess {
  /** ID du profil actif ; `null` = le propre profil. */
  activeAthleteId: string | null
  isOwnProfile: boolean
  /** Scopes effectifs de l'utilisateur sur l'athlète actif (vides si inconnus). */
  scopes: string[]
  hasRead: boolean
  hasWrite: boolean
}

/**
 * Accès effectif à l'athlète actif (F07, confort d'interface) : sert à griser
 * les actions et afficher les badges. Le backend reste l'autorité — une erreur
 * ici ne débloque rien, et les `403` sont gérés proprement aux points d'appel.
 *
 * Données issues des requêtes partagées (sportifs visibles + partages) : aucun
 * appel supplémentaire si ces listes sont déjà chargées par un écran.
 */
export function useAthleteAccess(): AthleteAccess {
  const activeAthleteId = useActiveAthleteStore((s) => s.activeAthleteId)
  const { data: athletes } = useAuthorizedAthletes()
  const { data: grantsPage } = useQuery({
    queryKey: queryKeys.grants.list(1),
    queryFn: () => listGrants(1),
  })

  const ownProfile = findOwnProfile(athletes ?? [])
  if (activeAthleteId === null || activeAthleteId === ownProfile?.id) {
    return { activeAthleteId, isOwnProfile: true, scopes: [], hasRead: true, hasWrite: true }
  }

  const grant = grantsPage?.results.find(
    (g): g is Grant => g.athlete_id === activeAthleteId && g.status === 'active',
  )
  // Un partage adressé à une équipe n'est pas visible par ses membres (point
  // ouvert F07) : sans partage lisible, on suppose un accès en lecture seule.
  const scopes = grant?.scopes ?? []
  return {
    activeAthleteId,
    isOwnProfile: false,
    scopes,
    hasRead: true,
    hasWrite: hasWriteAccess(scopes),
  }
}
