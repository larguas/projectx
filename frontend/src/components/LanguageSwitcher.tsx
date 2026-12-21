import { Check, Globe } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { LANGUAGES, resolveLanguage } from '@i18n/languages'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'

/**
 * Sélecteur de langue (F25/D8) : menu déroulant itérant le registre — noms
 * natifs (les noms de langue ne se traduisent pas), coche sur la langue
 * active. Le trigger conserve la pastille arrondie des layouts marketing/auth.
 */
export function LanguageSwitcher() {
  const { i18n, t } = useTranslation()
  const current = resolveLanguage(i18n.language)

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          aria-label={t('language.select')}
          className="flex items-center gap-2 rounded-full border border-border px-4 py-2 text-sm transition-opacity hover:opacity-70 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
        >
          <Globe className="size-4" aria-hidden />
          {current.label}
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        {LANGUAGES.map((language) => (
          <DropdownMenuItem
            key={language.code}
            onClick={() => void i18n.changeLanguage(language.code)}
          >
            {language.label}
            {language.code === current.code ? (
              <Check className="ms-auto size-4" aria-hidden />
            ) : null}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
