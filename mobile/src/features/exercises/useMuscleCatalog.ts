/**
 * Catalogue musculaire agrégé — portage mobile de
 * `frontend/src/features/exercises/useMuscleCatalog.ts`. Tous les muscles et
 * groupes, sur plusieurs pages (plafond de sécurité).
 */

import { useQuery } from '@tanstack/react-query';

import { queryKeys } from '@/api/queryKeys';

import { listMuscleGroups, listMuscles, type Muscle, type MuscleGroup } from './muscleApi';

/** Plafond de sécurité : ne pas suivre `next` indéfiniment si le backend répond mal. */
const MAX_PAGES = 5;

export interface MuscleCatalog {
  groups: MuscleGroup[];
  muscles: Muscle[];
}

/** Catalogue musculaire complet (muscles + groupes), agrégé sur les pages. */
export function useMuscleCatalog() {
  return useQuery({
    queryKey: queryKeys.muscleCatalog,
    queryFn: async (): Promise<MuscleCatalog> => {
      const [muscles, groups] = await Promise.all([
        aggregate(listMuscles),
        aggregate(listMuscleGroups),
      ]);
      return { muscles, groups };
    },
  });
}

/** Agrège une liste paginée sur toutes ses pages (plafond `MAX_PAGES`). */
async function aggregate<T>(
  list: (page: number) => Promise<{ results: T[]; next?: string | null }>,
): Promise<T[]> {
  const items: T[] = [];
  let page = 1;
  for (;;) {
    const result = await list(page);
    items.push(...result.results);
    if (!result.next || page >= MAX_PAGES) break;
    page += 1;
  }
  return items;
}