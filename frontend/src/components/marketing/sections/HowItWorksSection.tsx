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
              <div className="group relative flex h-full flex-col gap-3 overflow-hidden rounded-(--radius-lg) border border-border/60 bg-card p-6 shadow-soft transition-transform duration-(--duration-base) ease-(--ease-soft) hover:-translate-y-1">
                {/* Numéro fantôme : repère visuel, le sens est dans le texte. */}
                <span
                  aria-hidden="true"
                  className="pointer-events-none absolute -top-5 right-3 text-8xl font-bold tracking-tighter text-muted-foreground/10 transition-colors duration-(--duration-base) group-hover:text-primary/15"
                >
                  {String(index + 1).padStart(2, '0')}
                </span>
                <div className="relative">
                  <span className="flex size-11 items-center justify-center rounded-full bg-primary/10 text-primary">
                    <step.icon aria-hidden="true" />
                  </span>
                </div>
                <h3 className="relative text-lg font-semibold">{t(step.titleKey)}</h3>
                <p className="relative text-sm leading-relaxed text-muted-foreground">
                  {t(step.textKey)}
                </p>
              </div>
            </Reveal>
          </li>
        ))}
      </ol>
    </Section>
  )
}
