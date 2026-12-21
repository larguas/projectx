import i18n from 'i18next'
import { initReactI18next } from 'react-i18next'
import { getLanguage, isAppLanguage, SOURCE_LANGUAGE, type AppLanguage } from '@i18n/languages'
import { en, type Translation } from './en'

export type { AppLanguage }

const STORAGE_KEY = 'lang'

/**
 * i18n web (F25) : `en` est la langue source — chargée statiquement ; les
 * autres langues sont importées à la demande (`import()` +
 * `addResourceBundle`) : le bundle initial ne contient que `en`. react-i18next
 * (défauts `bindI18n: 'languageChanged'`, `bindI18nStore: ''`) ne se re-rend
 * que sur `languageChanged` : c'est le second `changeLanguage` de
 * `loadLanguage` (après ajout du pack) qui déclenche le re-rendu. Pendant le
 * chargement du pack, repli `en`.
 */

/** Chargement paresseux des packs non source (brouillons, relecture humaine en cours). */
const LOADERS: Partial<Record<AppLanguage, () => Promise<{ translation: Translation }>>> = {
  ar: async () => (await import('./ar')).ar,
  es: async () => (await import('./es')).es,
  fr: async () => (await import('./fr')).fr,
}

/** Ajoute le pack d'une langue à l'instance (no-op si `en` ou déjà chargé). */
async function loadLanguage(lng: AppLanguage): Promise<void> {
  if (lng === SOURCE_LANGUAGE || i18n.hasResourceBundle(lng, 'translation')) return
  const loader = LOADERS[lng]
  if (!loader) return
  const { translation } = await loader()
  i18n.addResourceBundle(lng, 'translation', translation, true, false)
  // `resolvedLanguage` a été calculé à l'init (seul `en` avait des
  // ressources → repli `en`) et i18next ne le recalcule pas sur `added` :
  // on relance la résolution via le chemin public pour que les lecteurs de
  // `resolvedLanguage` (formateurs Intl) voient la langue chargée. Pas de
  // boucle : l'écouteur `languageChanged` rappelle loadLanguage, qui est
  // alors un no-op (pack déjà chargé).
  if (i18n.language === lng) await i18n.changeLanguage(lng)
}

/** Détection : préférence stockée, puis langue du navigateur ; défaut `en`. */
function detectLanguage(): AppLanguage {
  if (typeof window === 'undefined') return SOURCE_LANGUAGE
  const stored = window.localStorage.getItem(STORAGE_KEY)
  if (stored !== null && isAppLanguage(stored)) return stored
  const browser = window.navigator.language?.toLowerCase().split('-')[0] ?? ''
  return isAppLanguage(browser) ? browser : SOURCE_LANGUAGE
}

/** Attributs `lang`/`dir` du document : RTL pour l'arabe (registre F25). */
function applyDocumentDirection(lng: string): void {
  if (typeof document === 'undefined') return
  const entry = getLanguage(lng)
  document.documentElement.lang = entry?.code ?? lng
  document.documentElement.dir = entry?.dir ?? 'ltr'
}

const initialLanguage = detectLanguage()

void i18n.use(initReactI18next).init({
  resources: { en },
  lng: initialLanguage,
  fallbackLng: SOURCE_LANGUAGE,
  interpolation: { escapeValue: false },
})

applyDocumentDirection(initialLanguage)

// Pack de la langue initiale chargé au démarrage si nécessaire. Les tests
// attendent cette promesse dans `src/test/setup.ts` (langue épinglée : fr).
export const initialLanguageReady = loadLanguage(initialLanguage)

// Mémorise le choix de l'utilisateur, met à jour `lang`/`dir` du document et
// charge le pack à la demande lors d'un changement de langue.
i18n.on('languageChanged', (lng) => {
  if (typeof window !== 'undefined') window.localStorage.setItem(STORAGE_KEY, lng)
  applyDocumentDirection(lng)
  if (isAppLanguage(lng)) void loadLanguage(lng)
})

export default i18n
