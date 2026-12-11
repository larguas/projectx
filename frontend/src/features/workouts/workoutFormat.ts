/**
 * Formatage d'affichage des plans (F08) : date-heure locale et masse en kg,
 * partagé entre la liste (`WorkoutsPanel`), la page détail
 * (`WorkoutDetailPage`), le constructeur (`WorkoutBuilder`) et le dialogue
 * de circuit (`CircuitDialog` — analyse des champs numériques effaçables).
 */

/** Date-heure lisible (ex. « 16 nov. 2026, 09:00 ») — repli sur la valeur brute si invalide. */
export function formatDateTime(value: string, locale: string): string {
  try {
    return new Intl.DateTimeFormat(locale, {
      dateStyle: 'medium',
      timeStyle: 'short',
    }).format(new Date(value))
  } catch {
    return value
  }
}

/** Masse en kg sans décimale superflue (ex. « 80 », « 82,5 » selon la locale). */
export function formatKg(value: number, locale: string): string {
  return new Intl.NumberFormat(locale, { maximumFractionDigits: 2 }).format(value)
}

/**
 * Champ numérique effaçable : vide (ou non numérique) → `null`
 * (champs optionnels du contrat — même convention dans le constructeur et
 * le dialogue de circuit).
 */
export function parseNullableNumber(raw: string): number | null {
  const trimmed = raw.trim()
  if (trimmed === '') return null
  const value = Number(trimmed)
  return Number.isFinite(value) ? value : null
}
