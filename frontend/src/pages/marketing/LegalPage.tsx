import type { ReactNode } from 'react'
import { useTranslation } from 'react-i18next'

import { Seo } from '@/components/marketing/Seo'
import { env } from '@/lib/env'

/** Date de rédaction (TODO(copy) : à mettre à jour à chaque révision juridique). */
const LEGAL_UPDATED = new Date('2026-11-15T12:00:00Z')

interface LegalPageProps {
  /** Clé du titre de la page (« marketing.legal.mentions.title »). */
  titleKey: string
  /** Clé SEO (« marketing.seo.mentions »…). */
  seoScope: 'home' | 'mentions' | 'privacy' | 'cgu'
  children: ReactNode
}

/**
 * Page légale (F04) : en-tête avec date de mise à jour et mention discrète que
 * les textes sont en attente de validation par un professionnel du droit,
 * contenu structuré en sections.
 */
export function LegalPage({ titleKey, seoScope, children }: LegalPageProps) {
  const { t, i18n } = useTranslation()
  const updatedLabel = new Intl.DateTimeFormat(i18n.resolvedLanguage ?? 'fr', {
    dateStyle: 'long',
  }).format(LEGAL_UPDATED)

  return (
    <>
      <Seo
        title={t(`marketing.seo.${seoScope}.title`, { app: env.appName })}
        description={t(`marketing.seo.${seoScope}.description`, { app: env.appName })}
      />
      <div className="mx-auto w-full max-w-3xl px-4 py-16 sm:px-6 sm:py-20">
        {/* h1 : une page = un titre principal (les blocs sont en h2, sans saut de niveau). */}
        <h1 className="text-title font-semibold tracking-tight">{t(titleKey)}</h1>
        <p className="mt-2 text-sm text-muted-foreground">
          {t('marketing.legal.updated', { date: updatedLabel })}
        </p>
        <p className="mt-4 text-xs leading-relaxed text-muted-foreground">
          {t('marketing.legal.reviewNote')}
        </p>

        <div className="mt-8 flex flex-col gap-8">{children}</div>
      </div>
    </>
  )
}

/** Bloc « titre + paragraphe » des pages légales. */
export function LegalBlock({ titleKey, textKey }: { titleKey: string; textKey: string }) {
  const { t } = useTranslation()

  return (
    <div className="flex flex-col gap-2">
      <h2 className="text-lg font-semibold">{t(titleKey)}</h2>
      {/* `app` est injecté partout : les textes qui ne l'utilisent pas s'en passent. */}
      <p className="leading-relaxed text-muted-foreground">{t(textKey, { app: env.appName })}</p>
    </div>
  )
}
