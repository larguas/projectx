/** Nombre localisé (« 1 234,5 » en fr), décimales plafonnées à `precision`. */
export function formatMetricValue(value: number, locale: string, precision: number): string {
  return new Intl.NumberFormat(locale, { maximumFractionDigits: precision }).format(value)
}

/** Valeur d'indicateur → chaîne affichée (`null`/non fini → « — »). */
export function formatMetricDisplay(
  value: number | null | undefined,
  locale: string,
  precision: number,
): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return '—'
  return formatMetricValue(value, locale, precision)
}

/** Durée en secondes → `mm:ss` (ou `h:mm:ss`) ; identique à l'affichage des offsets. */
export function formatDurationS(totalSeconds: number): string {
  if (!Number.isFinite(totalSeconds) || totalSeconds < 0) return '—'
  const seconds = Math.floor(totalSeconds)
  const hours = Math.floor(seconds / 3600)
  const minutes = Math.floor((seconds % 3600) / 60)
  const rest = seconds % 60
  const core = `${String(minutes).padStart(2, '0')}:${String(rest).padStart(2, '0')}`
  return hours > 0 ? `${hours}:${core}` : core
}

/** Rapport d'activation (0–1) → pourcentage entier localisé. */
export function formatRatioPercent(ratio: number, locale: string): string {
  if (!Number.isFinite(ratio)) return '—'
  return new Intl.NumberFormat(locale, { maximumFractionDigits: 0 }).format(ratio * 100)
}

/** Date/heure locale d'un run (« 17 nov. 2026, 07:55 »). */
export function formatRunDate(value: string, locale: string): string {
  try {
    return new Intl.DateTimeFormat(locale, {
      dateStyle: 'medium',
      timeStyle: 'short',
    }).format(new Date(value))
  } catch {
    return value
  }
}

/** Échappement d'une cellule CSV (guillemets doublés, virgules/points-virgules protégés). */
export function csvCell(value: string): string {
  return /[,";\n\r]/.test(value) ? `"${value.replaceAll('"', '""')}"` : value
}
