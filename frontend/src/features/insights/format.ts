import type { TFunction } from 'i18next'

/** « — » : valeur absente (insight insuffisant, côté non mesuré…). */
export const MISSING = '—'

/** Nombre localisé (fr : virgule décimale) ; `null` → « — ». */
export function formatNumber(value: number | null, locale: string, precision = 1): string {
  if (value === null || !Number.isFinite(value)) return MISSING
  return new Intl.NumberFormat(locale, {
    minimumFractionDigits: 0,
    maximumFractionDigits: precision,
  }).format(value)
}

/** Pourcentage localisé avec signe explicite ; `null` → « — ». */
export function formatPercent(value: number | null, locale: string): string {
  if (value === null || !Number.isFinite(value)) return MISSING
  const formatted = new Intl.NumberFormat(locale, {
    minimumFractionDigits: 0,
    maximumFractionDigits: 1,
  }).format(Math.abs(value))
  const sign = value > 0 ? '+' : value < 0 ? '−' : ''
  return `${sign}${formatted} %`
}

/**
 * Libellé localisé d'un caveat stable (F15) : repli `unknown` avec le code,
 * jamais de silence. Même convention que l'analyse de séance (F11).
 */
export function caveatLabel(t: TFunction, code: string): string {
  return t(`insights.caveats.${code}`, {
    code,
    defaultValue: t('insights.caveats.unknown', { code }),
  })
}
