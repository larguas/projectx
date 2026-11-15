import { Link } from 'react-router'
import { useTranslation } from 'react-i18next'

/** Page 404. */
export function NotFoundPage() {
  const { t } = useTranslation()

  return (
    <main className="flex min-h-screen flex-col items-center justify-center gap-6 p-8 text-center">
      <p className="text-sm font-medium uppercase tracking-widest text-muted-foreground">404</p>
      <h1 className="text-3xl font-semibold tracking-tight sm:text-4xl">{t('notFound.title')}</h1>
      <p className="max-w-md text-lg text-muted-foreground">{t('notFound.description')}</p>
      <Link
        to="/"
        className="rounded-full bg-primary px-5 py-2.5 text-sm font-medium text-primary-foreground transition-opacity hover:opacity-90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
      >
        {t('notFound.backHome')}
      </Link>
    </main>
  )
}
