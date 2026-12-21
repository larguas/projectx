// Registre des langues de l'application — source de vérité unique web + mobile.
// F25 : `en` est la langue source et par défaut ; D6 : chiffres arabes latins
// (locale Intl `ar-u-nu-latn`) ; D8 : les sélecteurs itèrent `LANGUAGES` (nom natif).

export const LANGUAGES = [
    { code: 'en', label: 'English', dir: 'ltr', intlLocale: 'en-GB' },
    { code: 'fr', label: 'Français', dir: 'ltr', intlLocale: 'fr-FR' },
    { code: 'es', label: 'Español', dir: 'ltr', intlLocale: 'es-ES' },
    { code: 'ar', label: 'العربية', dir: 'rtl', intlLocale: 'ar-u-nu-latn' },
] as const

export type AppLanguage = (typeof LANGUAGES)[number]['code']
export type LanguageEntry = (typeof LANGUAGES)[number]

/** Langue source : toute chaîne neuve est écrite d'abord dans ce pack. */
export const SOURCE_LANGUAGE: AppLanguage = 'en'

/** Langue de repli quand une clé manque dans la langue active. */
export const FALLBACK_LANGUAGE: AppLanguage = 'en'

/** Validation d'une chaîne contre le registre (détection navigateur/localisation). */
export function isAppLanguage(value: string): value is AppLanguage {
    return LANGUAGES.some((entry) => entry.code === value)
}

/** Entrée du registre pour un code donné (`undefined` si inconnu). */
export function getLanguage(code: string): LanguageEntry | undefined {
    return LANGUAGES.find((entry) => entry.code === code)
}
