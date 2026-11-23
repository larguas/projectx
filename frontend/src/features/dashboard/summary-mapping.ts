/**
 * F13 — Mapping synthèse backend → types d'affichage du tableau de bord.
 *
 * Fonctions pures : le frontend ne recalcule aucune agrégation (décision
 * d'architecture n°6), il copie/renomme les blocs `muscles` de
 * `GET /athletes/{id}/summary/` vers les types d'affichage de la phase 1.
 * Les valeurs (`value`, `asymmetry_pct`, tri) restent celles du backend,
 * fournies déjà triées par `value` décroissant.
 */

import type { components } from '@/api/schema'

import type { DashboardMuscle, DashboardMuscleGroup } from './types'

type Schemas = components['schemas']

/** Bloc `muscles.groups[]` → groupes d'affichage (ordre du backend conservé). */
export function toMuscleGroups(
  groups: readonly Schemas['AthleteSummaryMuscleGroup'][],
): DashboardMuscleGroup[] {
  return groups.map((group) => ({
    code: group.code,
    name: group.name,
    body_region: group.body_region,
    value: group.value,
    session_count: group.session_count,
    // `trend.points` porte aussi un `session_id` inutile à l'affichage.
    trend: group.trend.map((point) => ({ date: point.date, value: point.value })),
  }))
}

/** Bloc `muscles.muscles[]` → muscles d'affichage (ordre du backend conservé). */
export function toMuscles(muscles: readonly Schemas['AthleteSummaryMuscle'][]): DashboardMuscle[] {
  return muscles.map((muscle) => ({
    code: muscle.code,
    name: muscle.name,
    group_code: muscle.group_code,
    group_name: muscle.group_name,
    body_region: muscle.body_region,
    value: muscle.value,
    sides: { left: muscle.sides.left, right: muscle.sides.right },
    asymmetry_pct: muscle.asymmetry_pct,
  }))
}

/**
 * Muscles à afficher dans la carte équilibre : top `limit` par asymétrie
 * décroissante (les muscles sans asymétrie calculable — un côté manquant — ne
 * sont pris en compte que si AUCUN muscle n'en a) ; départage par `value`.
 */
export function topBalanceMuscles(
  muscles: readonly DashboardMuscle[],
  limit = 3,
): DashboardMuscle[] {
  const withAsymmetry = muscles.filter((muscle) => muscle.asymmetry_pct !== null)
  const pool = withAsymmetry.length > 0 ? withAsymmetry : muscles
  return [...pool]
    .sort((a, b) => {
      if (a.asymmetry_pct !== null && b.asymmetry_pct !== null) {
        return b.asymmetry_pct - a.asymmetry_pct
      }
      return b.value - a.value
    })
    .slice(0, limit)
}
