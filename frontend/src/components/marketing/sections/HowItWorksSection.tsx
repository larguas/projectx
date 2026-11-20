import { useTranslation } from 'react-i18next'
import { LineChart, Laptop, Zap } from 'lucide-react'

import { Reveal } from '@/components/motion/Reveal'
import { Section } from '@/components/Section'
import { cn } from '@/lib/utils'

/**
 * « Comment ça marche » (F04) : capteur → module → analyses en ligne.
 * Chaque étape porte la teinte de sa donnée, comme dans le bento (tokens
 * `--bento-*` de tokens.css) : l'étape 1 garde l'accent de marque, l'étape 2 le
 * teal du mouvement IMU, l'étape 3 le violet des graphiques. Les teintes pastel
 * bento-imu/bento-charts sont conçues pour la bande sombre du bento : en thème
 * clair, le glyphe d'icône est donc en `text-foreground` (lisible en clair ET
 * en sombre) sur un fond chip teinté, et l'identité couleur permanente est
 * portée par le numéro fantôme en watermark de la teinte. Chaînes de classes
 * littérales complètes — jamais de construction dynamique de noms Tailwind.
 */
const STEPS = [
  {
    icon: Zap,
    titleKey: 'marketing.howItWorks.step1Title',
    textKey: 'marketing.howItWorks.step1Text',
    chipClass: 'bg-primary/10 text-primary',
    ghostClass: 'text-primary/15 group-hover:text-primary/40',
    borderHoverClass: 'hover:border-primary/40',
  },
  {
    icon: Laptop,
    titleKey: 'marketing.howItWorks.step2Title',
    textKey: 'marketing.howItWorks.step2Text',
    chipClass: 'bg-bento-imu/15 text-foreground group-hover:bg-bento-imu/25',
    ghostClass: 'text-bento-imu/25 group-hover:text-bento-imu/40',
    borderHoverClass: 'hover:border-bento-imu/40',
  },
  {
    icon: LineChart,
    titleKey: 'marketing.howItWorks.step3Title',
    textKey: 'marketing.howItWorks.step3Text',
    chipClass: 'bg-bento-charts/15 text-foreground group-hover:bg-bento-charts/25',
    ghostClass: 'text-bento-charts/25 group-hover:text-bento-charts/40',
    borderHoverClass: 'hover:border-bento-charts/40',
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
            {/* h-full : la chaîne d'étirement ol → li → Reveal → carte doit rester
                ininterrompue, sinon chaque carte taille au contenu de son texte. */}
            <Reveal delay={index * 100} className="h-full">
              <div
                className={cn(
                  'group relative flex h-full flex-col gap-3 overflow-hidden rounded-(--radius-lg) border border-border/60 bg-card p-6 shadow-soft transition-[transform,border-color] duration-(--duration-base) ease-(--ease-soft) hover:-translate-y-1',
                  step.borderHoverClass,
                )}
              >
                {/* Numéro fantôme : repère visuel, le sens est dans le texte.
                    Watermark en teinte de l'étape (décoratif : opacité faible tolérée). */}
                <span
                  aria-hidden="true"
                  className={cn(
                    'pointer-events-none absolute -top-5 right-3 text-8xl font-bold tracking-tighter transition-colors duration-(--duration-base)',
                    step.ghostClass,
                  )}
                >
                  {String(index + 1).padStart(2, '0')}
                </span>
                <div className="relative">
                  <span
                    className={cn(
                      'flex size-11 items-center justify-center rounded-full transition-colors duration-(--duration-base)',
                      step.chipClass,
                    )}
                  >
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
