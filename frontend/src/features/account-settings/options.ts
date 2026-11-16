import type { AppLanguage } from '@/i18n'

/** Langues proposées pour le champ « langue » du profil (valeurs backend). */
export const PROFILE_LOCALES = ['fr', 'en'] as const satisfies readonly AppLanguage[]

export type ProfileLocale = (typeof PROFILE_LOCALES)[number]

/**
 * Fuseaux IANA courants proposés dans la liste. Le fuseau actuel de l'utilisateur
 * est toujours inclus (voir `timezoneOptions`) : le champ ne peut jamais perdre
 * une valeur existante.
 */
export const COMMON_TIMEZONES: readonly string[] = [
  'Europe/Paris',
  'Europe/Brussels',
  'Europe/Zurich',
  'Europe/Berlin',
  'Europe/London',
  'Europe/Madrid',
  'Africa/Casablanca',
  'America/Montreal',
  'America/Toronto',
  'America/New_York',
  'America/Chicago',
  'America/Denver',
  'America/Los_Angeles',
  'America/Sao_Paulo',
  'Asia/Dubai',
  'Asia/Tokyo',
  'Australia/Sydney',
  'UTC',
]

/** Fuseau détecté sur le navigateur (repli `Europe/Paris` si indisponible). */
export function detectedTimezone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || 'Europe/Paris'
  } catch {
    return 'Europe/Paris'
  }
}

/** Liste des options : fuseaux courants + valeur existante si absente. */
export function timezoneOptions(current: string | null | undefined): readonly string[] {
  if (current && !COMMON_TIMEZONES.includes(current)) {
    return [current, ...COMMON_TIMEZONES]
  }
  return COMMON_TIMEZONES
}
