/**
 * Hooks TanStack Query de la bibliothèque d'exercices (écran Exercices +
 * détail d'exercice). Clés centralisées dans `queryKeys` (exercises,
 * exercise, exerciseFacets).
 */

import { useQuery } from '@tanstack/react-query';

import { queryKeys } from '@/api/queryKeys';

import {
  getExercise,
  listExerciseFacets,
  listExercises,
  type ExerciseListFilters,
} from './exerciseApi';

/** Bibliothèque d'exercices (première page, filtres serveur). */
export function useExerciseList(filters?: ExerciseListFilters) {
  return useQuery({
    // L'objet est recopié (littéral) pour obtenir une signature d'index
    // compatible avec `queryKeys.exercises`.
    queryKey: queryKeys.exercises({ ...(filters ?? {}) }),
    queryFn: () => listExercises(1, filters),
  });
}

/** Facettes de la bibliothèque (zones / équipements / catégories). */
export function useExerciseFacets() {
  return useQuery({
    queryKey: queryKeys.exerciseFacets,
    queryFn: listExerciseFacets,
  });
}

/** Détail d'un exercice (démo, instructions, muscles). */
export function useExercise(id: string) {
  return useQuery({
    queryKey: queryKeys.exercise(id),
    enabled: !!id,
    queryFn: () => getExercise(id),
  });
}