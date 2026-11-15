import { useTranslation } from 'react-i18next'
import { LineChart, Laptop, Zap } from 'lucide-react'

import { Reveal } from '@/components/motion/Reveal'
import { Section } from '@/components/Section'

const STEPS = [
  {
    icon: Zap,
    titleKey: 'marketing.howItWorks.step1Title',
    textKey: 'marketing.howItWorks.step1Text',
  },
  {
    icon: Laptop,
    titleKey: 'marketing.howItWorks.step2Title',
    textKey: 'marketing.howItWorks.step2Text',
  },
  {
    icon: LineChart,
    titleKey: 'marketing.howItWorks.step3Title',
    textKey: 'marketing.howItWorks.step3Text',
  },
] as const

/** « Comment ça marche » (F04) : capteur → module → analyses en ligne. */
export function HowItWorksSection() {
  const { t } = useTranslation()

  return (
    <Section
      title={t('marketing.howItWorks.title')}
      description={t('marketing.howItWorks.intro')}
      className="mx-auto w-full max-w-(--container-marketing) px-4 py-16 sm:px-6 sm:py-24"
    >
      <ol className="grid gap-4 md:grid-cols-3">
        {STEPS.map((step, index) => (
          <li key={step.titleKey} className="h-full">
            <Reveal delay={index * 100}>
              <div className="flex h-full flex-col gap-3 rounded-(--radius-lg) border border-border/60 bg-card p-6">
                <div className="flex items-center justify-between">
                  <span className="flex size-11 items-center justify-center rounded-full bg-primary/10 text-primary">
                    <step.icon aria-hidden="true" />
                  </span>
                  <span
                    className="text-sm font-medium tabular-nums text-muted-foreground"
                    aria-hidden="true"
                  >
                    {index + 1}
                  </span>
                </div>
                <h3 className="text-lg font-semibold">{t(step.titleKey)}</h3>
                <p className="text-sm leading-relaxed text-muted-foreground">{t(step.textKey)}</p>
              </div>
            </Reveal>
          </li>
        ))}
      </ol>
    </Section>
  )
}
