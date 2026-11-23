import type { TFunction } from 'i18next'

/** Date/heure locale (ex. « 17 nov. 2026, 07:55 ») ; la valeur brute en échec. */
export function formatDateTime(value: string, locale: string): string {
  try {
    return new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'short' }).format(
      new Date(value),
    )
  } catch {
    return value
  }
}

/** Durée `started_at` → `ended_at` ; « — » tant que la séance n'est pas terminée. */
export function formatDuration(
  startedAt: string | null,
  endedAt: string | null,
  t: TFunction,
): string {
  if (!startedAt || !endedAt) return '—'
  const ms = new Date(endedAt).getTime() - new Date(startedAt).getTime()
  if (Number.isNaN(ms) || ms < 0) return '—'

  const totalMinutes = Math.round(ms / 60_000)
  const hours = Math.floor(totalMinutes / 60)
  const minutes = totalMinutes % 60
  if (hours > 0) return t('sessions.duration.hours', { h: hours, m: minutes })
  return t('sessions.duration.minutes', { m: minutes })
}

/** Durée cumulée en secondes → libellé localisé (« 3 h 15 » / « 45 min »). */
export function formatTotalSeconds(totalS: number | null, t: TFunction): string {
  if (totalS === null) return '—'
  const totalMinutes = Math.round(totalS / 60)
  const hours = Math.floor(totalMinutes / 60)
  const minutes = totalMinutes % 60
  if (hours > 0) return t('sessions.duration.hours', { h: hours, m: minutes })
  return t('sessions.duration.minutes', { m: minutes })
}

/** Décalage d'annotation en `mm:ss` (ou `h:mm:ss`) depuis le début d'acquisition. */
export function formatOffsetMs(ms: number): string {
  if (!Number.isFinite(ms) || ms < 0) return '—'
  const totalSeconds = Math.floor(ms / 1000)
  const hours = Math.floor(totalSeconds / 3600)
  const minutes = Math.floor((totalSeconds % 3600) / 60)
  const seconds = totalSeconds % 60
  const core = `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`
  return hours > 0 ? `${hours}:${core}` : core
}
