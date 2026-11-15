import i18n from 'i18next'
import { initReactI18next } from 'react-i18next'
import { en } from './en'
import { fr } from './fr'

export type AppLanguage = 'fr' | 'en'

const STORAGE_KEY = 'lang'

/** Détection : préférence stockée, puis langue du navigateur ; défaut `fr`. */
function detectLanguage(): AppLanguage {
  if (typeof window === 'undefined') return 'fr'
  const stored = window.localStorage.getItem(STORAGE_KEY)
  if (stored === 'fr' || stored === 'en') return stored
  const browser = window.navigator.language?.toLowerCase() ?? ''
  if (browser.startsWith('en')) return 'en'
  return 'fr'
}

void i18n.use(initReactI18next).init({
  resources: { fr, en },
  lng: detectLanguage(),
  fallbackLng: 'fr',
  interpolation: { escapeValue: false },
})

// Mémorise le choix de l'utilisateur pour les prochaines visites.
i18n.on('languageChanged', (lng) => {
  if (typeof window !== 'undefined') window.localStorage.setItem(STORAGE_KEY, lng)
})

export default i18n
