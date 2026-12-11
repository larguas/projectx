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

import type { DashboardMuscle, DashboardMuscleGroup, HeatmapDay, HeatmapWeek } from './types'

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

/** Date UTC d'un `'YYYY-MM-DD'` (`T00:00:00Z` — pas de décalage local). */
function utcDateOnly(iso: string): Date {
  return new Date(`${iso}T00:00:00Z`)
}

/**
 * Heatmap annuelle : jours (du plus ancien au plus récent) → colonnes de
 * semaines, lundi en tête, 7 cases par colonne. La première colonne est
 * complétée par des `null` jusqu'au lundi, la dernière jusqu'au dimanche —
 * les lignes de la grille restent alignées sur les jours de semaine.
 *
 * agencement pur : aucune agrégation n'est recalculée, les valeurs sont
 * copiées telles quelles du backend (même principe que les mappings muscles).
 */
export function toHeatmapWeeks(days: readonly HeatmapDay[]): HeatmapWeek[] {
  if (days.length === 0) return []
  const first = days[0]
  // Lundi = 0 … dimanche = 6 (`getUTCDay` : dimanche = 0).
  const lead = first === undefined ? 0 : (utcDateOnly(first.date).getUTCDay() + 6) % 7
  const weeks: HeatmapWeek[] = []
  let week: HeatmapWeek = Array.from({ length: lead }, () => null)
  for (const day of days) {
    week.push(day)
    if (week.length === 7) {
      weeks.push(week)
      week = []
    }
  }
  if (week.length > 0) {
    while (week.length < 7) week.push(null)
    weeks.push(week)
  }
  return weeks
}
