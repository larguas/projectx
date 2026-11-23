/**
 * Bandes d'affichage de l'écart gauche/droite (F13, réutilisé par F14).
 *
 * Seuils de LECTURE uniquement (choix de la teinte du badge) : aucune logique
 * métier, le pourcentage d'asymétrie est calculé côté backend.
 */

export type BalanceBand = 'balanced' | 'watch' | 'high'

/** Seuils d'affichage de l'écart G/D (confort de lecture, pas de logique métier). */
export const BALANCE_BANDS: Record<
  BalanceBand,
  { maxPct: number; badgeVariant: 'success' | 'warning' | 'destructive' }
> = {
  balanced: { maxPct: 10, badgeVariant: 'success' },
  watch: { maxPct: 25, badgeVariant: 'warning' },
  high: { maxPct: Number.POSITIVE_INFINITY, badgeVariant: 'destructive' },
}

export function bandFor(pct: number): BalanceBand {
  if (pct < BALANCE_BANDS.balanced.maxPct) return 'balanced'
  if (pct <= BALANCE_BANDS.watch.maxPct) return 'watch'
  return 'high'
}
