/**
 * Utilitaires de graphiques — portage de `frontend/src/lib/chart-theme.ts`
 * (uniquement ce qui est utile en React Native : les options uPlot/Recharts
 * n'existent pas ici, les graphs sont faits main en react-native-svg).
 *
 * Règle : aucune couleur en dur dans les composants — ces fonctions dérivent
 * des tokens du thème (`useTheme()` / `chartPalette` / `sequentialPalette`).
 */

/**
 * Dérive une couleur à alpha donné depuis une couleur résolue (hex `#rgb`/
 * `#rrggbb` ou `rgb()/rgba()`). Couleurs illisibles → renvoyée telle quelle.
 */
export function withAlpha(color: string, alpha: number): string {
  const hex = color.match(/^#([0-9a-f]{3}|[0-9a-f]{6})$/i);
  if (hex) {
    let h = hex[1] ?? '';
    if (h.length === 3) {
      h = h
        .split('')
        .map((c) => c + c)
        .join('');
    }
    return `rgba(${parseInt(h.slice(0, 2), 16)}, ${parseInt(h.slice(2, 4), 16)}, ${parseInt(
      h.slice(4, 6),
      16,
    )}, ${alpha})`;
  }
  const rgb = color.match(/^rgba?\(([^)]+)\)$/);
  if (rgb) {
    const parts = (rgb[1] ?? '').split(/[\s,/]+/).filter(Boolean);
    if (parts.length >= 3) {
      return `rgba(${parts[0]}, ${parts[1]}, ${parts[2]}, ${alpha})`;
    }
  }
  return color;
}

/** Formate une valeur pour les graphs/indicateurs (1 décimale max). */
export function formatMetricValue(value: number): string {
  return new Intl.NumberFormat(undefined, { maximumFractionDigits: 1 }).format(value);
}

/** Pourcentage signé avec le signe moins typographique (−) pour les négatifs. */
export function formatSignedPct(value: number): string {
  const rounded = Math.round(value * 10) / 10;
  const abs = Math.abs(rounded).toLocaleString(undefined, { maximumFractionDigits: 1 });
  const sign = rounded > 0 ? '+' : rounded < 0 ? '−' : '';
  return `${sign}${abs} %`;
}

/** Delta d'une fenêtre courante vs précédente (null si base ≤ 0). */
export function previousWindowDelta(current: number, previous: number): number | null {
  if (previous <= 0) return null;
  return ((current - previous) / previous) * 100;
}

/** Durée en secondes → « Xh Ymin » / « Ymin » (affichage compact). */
export function formatTotalSeconds(seconds: number | null | undefined): string {
  if (seconds === null || seconds === undefined || seconds <= 0) return '0 min';
  const h = Math.floor(seconds / 3600);
  const m = Math.round((seconds % 3600) / 60);
  if (h > 0) return m > 0 ? `${h} h ${m} min` : `${h} h`;
  return `${m} min`;
}

/** Date ISO → libellé court « 24 nov. » (locale de l'appareil). */
export function shortDateLabel(iso: string): string {
  return new Date(iso).toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
}

/** Date ISO → libellé moyen « 24 nov. 2026 ». */
export function mediumDateLabel(iso: string): string {
  return new Date(iso).toLocaleDateString(undefined, {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
}

/**
 * Hash déterministe d'un code de groupe → index de palette stable.
 * Même approche que `MuscleActivityCard.colorFor` du frontend : la couleur
 * d'un groupe ne change pas d'un rendu à l'autre.
 */
export function stableColorIndex(code: string, paletteLength: number): number {
  let sum = 0;
  for (let i = 0; i < code.length; i += 1) {
    sum += code.charCodeAt(i);
  }
  return sum % paletteLength;
}