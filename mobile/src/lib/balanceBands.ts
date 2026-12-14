/**
 * Bandes d'affichage de l'écart gauche/droite (portage de
 * `frontend/src/lib/balance-bands.ts`).
 *
 * Seuils de LECTURE uniquement (choix de la teinte du badge) : aucune logique
 * métier, le pourcentage d'asymétrie est calculé côté backend
 * (`asymmetry_pct`) — jamais recalculé ici.
 */

export type BalanceBand = 'balanced' | 'watch' | 'high';

/** Seuils d'affichage de l'écart G/D (confort de lecture, pas de logique métier). */
export const BALANCE_BANDS: Record<
  BalanceBand,
  { maxPct: number; tone: 'success' | 'warning' | 'destructive' }
> = {
  balanced: { maxPct: 10, tone: 'success' },
  watch: { maxPct: 25, tone: 'warning' },
  high: { maxPct: Number.POSITIVE_INFINITY, tone: 'destructive' },
};

/** Bande de lecture d'un écart G/D (%), d'après les seuils d'affichage. */
export function bandFor(pct: number): BalanceBand {
  if (pct < BALANCE_BANDS.balanced.maxPct) return 'balanced';
  if (pct <= BALANCE_BANDS.watch.maxPct) return 'watch';
  return 'high';
}