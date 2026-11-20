import { useQuery } from '@tanstack/react-query'

import { queryKeys } from '@/api/queryKeys'

import { listMuscleGroups, listMuscles, type Muscle, type MuscleGroup } from './muscleApi'

/** Plafond de sécurité : ne pas suivre `next` indéfiniment si le backend répond mal. */
const MAX_PAGES = 5

export interface MuscleCatalog {
  groups: MuscleGroup[]
  muscles: Muscle[]
}

/**
 * Catalogue musculaire (F08) : tous les muscles et groupes, agrégés sur
 * plusieurs pages. Alimente le sélecteur de muscles réutilisable (exercices,
 * puis placements en F09). L'affichage des muscles d'un exercice lit le muscle
 * imbriqué renvoyé par le backend (`Exercise.muscles`).
 */
export function useMuscleCatalog() {
  return useQuery({
    queryKey: queryKeys.muscles.catalog(),
    queryFn: async (): Promise<MuscleCatalog> => {
      const [muscles, groups] = await Promise.all([
        aggregate(listMuscles),
        aggregate(listMuscleGroups),
      ])
      return { muscles, groups }
    },
  })
}

/** Agrège une liste paginée sur toutes ses pages (plafond `MAX_PAGES`). */
async function aggregate<T>(
  list: (page: number) => Promise<{ results: T[]; next?: string | null }>,
): Promise<T[]> {
  const items: T[] = []
  let page = 1
  for (;;) {
    const data = await list(page)
    items.push(...data.results)
    if (!data.next || page >= MAX_PAGES) break
    page += 1
  }
  return items
}
