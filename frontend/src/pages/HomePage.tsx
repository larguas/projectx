import { useTranslation } from 'react-i18next'
import { LanguageSwitcher } from '@/components/LanguageSwitcher'
import { env } from '@/lib/env'

/** Page d'accueil provisoire (remplacée par le site marketing en F04). */
export function HomePage() {
  const { t } = useTranslation()

  return (
    <main className="flex min-h-screen flex-col items-center justify-center gap-8 p-8">
      <div className="flex flex-col items-center gap-6 text-center">
        <p className="text-sm font-medium uppercase tracking-widest text-muted-foreground">
          {env.appName}
        </p>
        <h1 className="text-4xl font-semibold tracking-tight sm:text-5xl">{t('home.title')}</h1>
        <p className="max-w-md text-lg text-muted-foreground">{t('home.description')}</p>
      </div>
      <LanguageSwitcher />
    </main>
  )
}
