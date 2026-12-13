/**
 * F24 — Hooks TanStack Query des mensurations corporelles.
 *
 * Toutes les valeurs affichées (séries, dernière valeur, écart, compteur)
 * viennent de l'endpoint de progression : le frontend affiche, il ne recalcule
 * aucune règle métier (même principe que le suivi pondéral, F22).
 */

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'

import { queryKeys, type MeasurementListFilters } from '@/api/queryKeys'

import {
  createMeasurementEntry,
  deleteMeasurementEntry,
  getMeasurementProgress,
  listMeasurementEntries,
  listMeasurementSites,
  updateMeasurementEntry,
  type MeasurementEntryCreate,
  type MeasurementEntryUpdate,
} from './measurementsApi'

/**
 * Séances du sportif (liste paginée, filtres de période optionnels). La page
 * par défaut du backend couvre le suivi ; `page` ne change que si l'historique
 * déborde.
 */
export function useMeasurementEntries(
  athleteId: string | null,
  options: { page?: number; filters?: MeasurementListFilters } = {},
) {
  const { page = 1, filters } = options
  return useQuery({
    queryKey: queryKeys.bodyMeasurements.list(athleteId ?? 'none', page, filters),
    queryFn: () => listMeasurementEntries(athleteId as string, filters, page),
    enabled: athleteId !== null,
  })
}

/** Catalogue des points de mesure (données statiques côté serveur). */
export function useMeasurementSites(athleteId: string | null) {
  return useQuery({
    queryKey: queryKeys.bodyMeasurements.sites(athleteId ?? 'none'),
    queryFn: () => listMeasurementSites(athleteId as string),
    enabled: athleteId !== null,
  })
}

/** Suivi des mensurations (séries par point, dernière valeur, écart). */
export function useMeasurementProgress(athleteId: string | null) {
  return useQuery({
    queryKey: queryKeys.bodyMeasurements.progress(athleteId ?? 'none'),
    queryFn: () => getMeasurementProgress(athleteId as string),
    enabled: athleteId !== null,
  })
}

/**
 * Invalidation du domaine après toute mutation : liste, catalogue et progression
 * se rafraîchissent ensemble (le graphique et l'historique en dépendent).
 */
function useInvalidateBodyMeasurements() {
  const queryClient = useQueryClient()
  return () => queryClient.invalidateQueries({ queryKey: queryKeys.bodyMeasurements.all })
}

/** Enregistrement d'une séance (409 `entry_exists` remonté à l'appelant). */
export function useCreateMeasurementEntry(athleteId: string) {
  const invalidate = useInvalidateBodyMeasurements()
  return useMutation({
    mutationFn: (input: MeasurementEntryCreate) => createMeasurementEntry(athleteId, input),
    onSuccess: invalidate,
  })
}

/** Mise à jour d'une séance (`values` = remplacement complet ; conflit : 409). */
export function useUpdateMeasurementEntry(athleteId: string) {
  const invalidate = useInvalidateBodyMeasurements()
  return useMutation({
    mutationFn: ({ entryId, input }: { entryId: string; input: MeasurementEntryUpdate }) =>
      updateMeasurementEntry(athleteId, entryId, input),
    onSuccess: invalidate,
  })
}

/** Suppression d'une séance (valeurs en cascade). */
export function useDeleteMeasurementEntry(athleteId: string) {
  const invalidate = useInvalidateBodyMeasurements()
  return useMutation({
    mutationFn: (entryId: string) => deleteMeasurementEntry(athleteId, entryId),
    onSuccess: invalidate,
  })
}
