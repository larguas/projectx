import { useQuery } from '@tanstack/react-query'

import { queryKeys } from '@/api/queryKeys'
import { listDevices } from '@/features/devices/deviceApi'
import { listExercises } from '@/features/exercises/exerciseApi'
import { useAuthorizedAthletes } from '@/features/athletes/useAuthorizedAthletes'

/**
 * Options des filtres de la liste des séances (F10) : sportifs autorisés
 * (propre profil + partages), exercices de la bibliothèque (non archivés) et
 * capteurs visibles. Ces listes alimentent les sélecteurs de filtres ; elles
 * ne participent pas au cache de la liste elle-même.
 */
export function useSessionFilterOptions() {
  const athletes = useAuthorizedAthletes()

  const exercises = useQuery({
    queryKey: queryKeys.exercises.list(1, { is_archived: false }),
    queryFn: () => listExercises(1, { is_archived: false }),
  })

  const devices = useQuery({
    queryKey: queryKeys.devices.list(1),
    queryFn: () => listDevices(1),
  })

  return { athletes, exercises, devices }
}
