/**
 * Formatage des insights (F15) — portage mobile de
 * `frontend/src/features/insights/format.ts`. Formats numériques purs, aucun
 * texte localisé (les libellés viennent de l'i18n).
 */

import type { TFunction } from 'i18next';

/** Valeur manquante affichée (« — »). */
export const MISSING = '—';

/** Nombre localisé (min 0, max `precision` décimales) ; null/non fini → « — ». */
export function formatNumber(value: number | null | undefined, locale: string, precision = 1): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return MISSING;
  return new Intl.NumberFormat(locale, { minimumFractionDigits: 0, maximumFractionDigits: precision }).format(value);
}

/** Pourcentage avec signe explicite (`+` / `−` U+2212) et suffixe ` %`. */
export function formatPercent(value: number | null | undefined, locale: string): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return MISSING;
  const abs = new Intl.NumberFormat(locale, { maximumFractionDigits: 1 }).format(Math.abs(value));
  const sign = value > 0 ? '+' : value < 0 ? '\u2212' : '';
  return `${sign}${abs} %`;
}

/** Libellé localisé d'un code de réserve (`insights.caveats.<code>`, inconnu → `unknown`). */
export function caveatLabel(t: TFunction, code: string): string {
  return t(`insights.caveats.${code}`, {
    code,
    defaultValue: t('insights.caveats.unknown', { code }),
  });
}