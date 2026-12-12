/**
 * F22 — Hooks TanStack Query du suivi pondéral.
 *
 * Toutes les valeurs affichées (points, tendance, écart à l'objectif, état du
 * check-in) viennent de l'endpoint de progression : le frontend affiche, il ne
 * recalcule aucune règle métier.
 */

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'

import { queryKeys, type BodyWeightListFilters } from '@/api/queryKeys'

import {
  createWeightEntry,
  deleteWeightEntry,
  getBodyWeightProgress,
  getWeightPlan,
  listWeightEntries,
  updateWeightEntry,
  updateWeightPlan,
  type WeightEntryCreate,
  type WeightEntryUpdate,
  type WeightPlanInput,
} from './bodyWeightApi'

/**
 * Pesées du sportif (liste paginée, filtres de période optionnels). La page
 * par défaut du backend (50) couvre le suivi pondéral ; `page` ne change que
 * si l'historique déborde.
 */
export function useWeightEntries(
  athleteId: string | null,
  options: { page?: number; filters?: BodyWeightListFilters } = {},
) {
  const { page = 1, filters } = options
  return useQuery({
    queryKey: queryKeys.bodyWeight.list(athleteId ?? 'none', page, filters),
    queryFn: () => listWeightEntries(athleteId as string, filters, page),
    enabled: athleteId !== null,
  })
}

/** Plan de suivi effectif (défauts si jamais personnalisé). */
export function useWeightPlan(athleteId: string | null) {
  return useQuery({
    queryKey: queryKeys.bodyWeight.plan(athleteId ?? 'none'),
    queryFn: () => getWeightPlan(athleteId as string),
    enabled: athleteId !== null,
  })
}

/** Progression pondérale (points, tendance, objectif, check-in). */
export function useBodyWeightProgress(athleteId: string | null) {
  return useQuery({
    queryKey: queryKeys.bodyWeight.progress(athleteId ?? 'none'),
    queryFn: () => getBodyWeightProgress(athleteId as string),
    enabled: athleteId !== null,
  })
}

/**
 * Invalidation du domaine après toute mutation (pesée ou plan) : liste, plan
 * et progression se rafraîchissent ensemble — le poids du profil et l'état du
 * check-in en dépendent.
 */
function useInvalidateBodyWeight() {
  const queryClient = useQueryClient()
  return () => queryClient.invalidateQueries({ queryKey: queryKeys.bodyWeight.all })
}

/** Enregistrement d'une pesée (409 `entry_exists` remonté à l'appelant). */
export function useCreateWeightEntry(athleteId: string) {
  const invalidate = useInvalidateBodyWeight()
  return useMutation({
    mutationFn: (input: WeightEntryCreate) => createWeightEntry(athleteId, input),
    onSuccess: invalidate,
  })
}

/** Mise à jour d'une pesée (conflit de date : 409). */
export function useUpdateWeightEntry(athleteId: string) {
  const invalidate = useInvalidateBodyWeight()
  return useMutation({
    mutationFn: ({ entryId, input }: { entryId: string; input: WeightEntryUpdate }) =>
      updateWeightEntry(athleteId, entryId, input),
    onSuccess: invalidate,
  })
}

/** Suppression d'une pesée. */
export function useDeleteWeightEntry(athleteId: string) {
  const invalidate = useInvalidateBodyWeight()
  return useMutation({
    mutationFn: (entryId: string) => deleteWeightEntry(athleteId, entryId),
    onSuccess: invalidate,
  })
}

/** Mise à jour du plan de suivi (PUT tolérant). */
export function useUpdateWeightPlan(athleteId: string) {
  const invalidate = useInvalidateBodyWeight()
  return useMutation({
    mutationFn: (input: WeightPlanInput) => updateWeightPlan(athleteId, input),
    onSuccess: invalidate,
  })
}
