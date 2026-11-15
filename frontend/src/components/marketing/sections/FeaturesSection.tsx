import { useTranslation } from 'react-i18next'
import { Activity, BarChart3, Move3D, Share2, TrendingUp } from 'lucide-react'

import { Reveal } from '@/components/motion/Reveal'
import { Section } from '@/components/Section'

const FEATURES = [
  {
    icon: Activity,
    titleKey: 'marketing.features.emgTitle',
    textKey: 'marketing.features.emgText',
  },
  { icon: Move3D, titleKey: 'marketing.features.imuTitle', textKey: 'marketing.features.imuText' },
  {
    icon: BarChart3,
    titleKey: 'marketing.features.chartsTitle',
    textKey: 'marketing.features.chartsText',
  },
  {
    icon: TrendingUp,
    titleKey: 'marketing.features.progressTitle',
    textKey: 'marketing.features.progressText',
  },
  {
    icon: Share2,
    titleKey: 'marketing.features.sharingTitle',
    textKey: 'marketing.features.sharingText',
  },
] as const

/** Fonctionnalités (F04) : grille de cartes, ancre « Produit ». */
export function FeaturesSection() {
  const { t } = useTranslation()

  return (
    <Section
      id="produit"
      tabIndex={-1}
      title={t('marketing.features.title')}
      description={t('marketing.features.intro')}
      className="mx-auto w-full max-w-(--container-marketing) scroll-mt-20 px-4 py-16 sm:px-6 sm:py-24"
    >
      {/* 5 cartes : la dernière s'étale sur toute la ligne pour équilibrer la grille. */}
      <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {FEATURES.map((feature, index) => (
          <li
            key={feature.titleKey}
            className={index === 4 ? 'sm:col-span-2 lg:col-span-2' : undefined}
          >
            <Reveal delay={(index % 3) * 80}>
              <div className="flex h-full flex-col gap-3 rounded-(--radius-lg) border border-border/60 bg-card p-6">
                <span className="flex size-11 items-center justify-center rounded-full bg-primary/10 text-primary">
                  <feature.icon aria-hidden="true" />
                </span>
                <h3 className="text-lg font-semibold">{t(feature.titleKey)}</h3>
                <p className="text-sm leading-relaxed text-muted-foreground">
                  {t(feature.textKey)}
                </p>
              </div>
            </Reveal>
          </li>
        ))}
      </ul>
    </Section>
  )
}
