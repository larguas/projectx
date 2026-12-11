/**
 * Formatage d'affichage des plans (F08) : date-heure locale et masse en kg,
 * partagé entre la liste (`WorkoutsPanel`) et la page détail (`WorkoutDetailPage`).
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
