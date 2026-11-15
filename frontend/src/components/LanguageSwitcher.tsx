import { useTranslation } from 'react-i18next'
import type { AppLanguage } from '@/i18n'

const LANGUAGES: readonly AppLanguage[] = ['fr', 'en']

/** Bascule la langue de l'interface (le bouton affiche la langue cible). */
export function LanguageSwitcher() {
  const { i18n, t } = useTranslation()
  const current: AppLanguage = LANGUAGES.includes(i18n.resolvedLanguage as AppLanguage)
    ? (i18n.resolvedLanguage as AppLanguage)
    : 'fr'
  const next = LANGUAGES[(LANGUAGES.indexOf(current) + 1) % LANGUAGES.length]

  return (
    <button
      type="button"
      onClick={() => void i18n.changeLanguage(next)}
      // Le nom accessible contient le texte visible (langue cible) :
      // « Passer en English » / « Switch to Français ».
      aria-label={t('language.switchTo', { language: t(`language.${next}`) })}
      className="rounded-full border border-border px-4 py-2 text-sm transition-opacity hover:opacity-70 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
    >
      {t(`language.${next}`)}
    </button>
  )
}
