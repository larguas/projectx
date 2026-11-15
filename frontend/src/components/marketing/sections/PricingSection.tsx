import { useTranslation } from 'react-i18next'

import { Badge } from '@/components/ui/badge'
import { Section } from '@/components/Section'

/** Tarifs (F04) : aperçu statique « à venir » — relié au backend en F19. */
export function PricingSection() {
  const { t } = useTranslation()

  return (
    <Section
      id="tarifs"
      tabIndex={-1}
      title={t('marketing.pricing.title')}
      className="mx-auto w-full max-w-(--container-marketing) scroll-mt-20 px-4 py-16 sm:px-6 sm:py-24"
    >
      {/* TODO(F19) : remplacer par les offres réelles fournies par le backend. */}
      <div className="flex flex-col items-center gap-4 rounded-(--radius-lg) border border-dashed border-border/60 bg-card/50 px-6 py-16 text-center">
        <Badge variant="secondary">{t('marketing.pricing.badge')}</Badge>
        <p className="max-w-md text-base leading-relaxed text-muted-foreground">
          {t('marketing.pricing.intro')}
        </p>
      </div>
    </Section>
  )
}
