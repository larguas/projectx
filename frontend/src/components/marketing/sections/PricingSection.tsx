import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router'
import { ArrowRight, Check } from 'lucide-react'

import { Reveal } from '@/components/motion/Reveal'
import { Section } from '@/components/Section'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'

type Billing = 'monthly' | 'annual'

/**
 * TODO(F19) : brancher ces formules sur les offres réelles du backend
 * (montants, périodes et périmètre de chaque formule). En attendant, la
 * section présente l'offre de lancement, marquée « indicative » ; aucune
 * facturation n'est possible avant l'ouverture des inscriptions.
 */
const TIERS = [
  { id: 'essential', recommended: false },
  { id: 'athlete', recommended: true },
  { id: 'coach', recommended: false },
] as const

type Tier = (typeof TIERS)[number]

/** Bascule mensuel/annuel : simple état local, la réduction annuelle est affichée. */
function BillingToggle({
  billing,
  onChange,
}: {
  billing: Billing
  onChange: (billing: Billing) => void
}) {
  const { t } = useTranslation()

  return (
    <div
      role="group"
      aria-label={t('marketing.pricing.billingLabel')}
      className="flex items-center gap-1 rounded-full border border-border/60 bg-secondary p-1"
    >
      {(['monthly', 'annual'] as const).map((mode) => {
        const active = billing === mode
        return (
          <button
            key={mode}
            type="button"
            aria-pressed={active}
            onClick={() => onChange(mode)}
            className={cn(
              'flex items-center rounded-full px-3.5 py-1.5 text-sm font-medium transition-colors duration-(--duration-fast)',
              active
                ? 'bg-card text-foreground shadow-soft'
                : 'text-muted-foreground hover:text-foreground',
            )}
          >
            {t(
              mode === 'monthly'
                ? 'marketing.pricing.billingMonthly'
                : 'marketing.pricing.billingAnnual',
            )}
            {mode === 'annual' && (
              <span className="ml-1.5 rounded-full bg-success/10 px-1.5 py-0.5 text-xs font-medium text-success">
                {t('marketing.pricing.annualHint')}
              </span>
            )}
          </button>
        )
      })}
    </div>
  )
}

/** Carte d'une formule : nom, prix (selon la période choisie), inclusions, CTA beta. */
function TierCard({ tier, billing }: { tier: Tier; billing: Billing }) {
  const { t } = useTranslation()
  const prefix = `marketing.pricing.tiers.${tier.id}`
  const isAnnual = billing === 'annual'
  const features = t(`${prefix}.features`, { returnObjects: true }) as unknown as string[]

  // Ligne de note sous le prix : « gratuit » pour l'entrée, équivalent mensuel
  // en annuel. La hauteur est réservée pour éviter tout saut à la bascule.
  const note =
    tier.id === 'essential'
      ? t('marketing.pricing.freeNote')
      : isAnnual
        ? t(`${prefix}.equivalentAnnual`)
        : ''

  return (
    <article
      aria-labelledby={`${tier.id}-title`}
      className={cn(
        'relative flex h-full flex-col gap-5 rounded-(--radius-lg) border bg-card p-6',
        tier.recommended ? 'border-primary/50 shadow-card' : 'border-border/70',
      )}
    >
      {tier.recommended && (
        <Badge variant="primary" className="absolute -top-3 left-1/2 -translate-x-1/2">
          {t('marketing.pricing.recommended')}
        </Badge>
      )}

      <div className="flex flex-col gap-1">
        <h3
          id={`${tier.id}-title`}
          className="text-lg font-semibold tracking-tight text-foreground"
        >
          {t(`${prefix}.name`)}
        </h3>
        <p className="text-sm leading-relaxed text-muted-foreground">{t(`${prefix}.tagline`)}</p>
      </div>

      <div className="flex flex-col">
        <div className="flex items-baseline gap-1.5">
          <span className="text-title font-semibold tracking-tight text-foreground">
            {t(isAnnual ? `${prefix}.priceAnnual` : `${prefix}.priceMonthly`)}
          </span>
          {tier.id !== 'essential' && (
            <span className="text-sm text-muted-foreground">
              {t(isAnnual ? 'marketing.pricing.perYear' : 'marketing.pricing.perMonth')}
            </span>
          )}
        </div>
        <span className="mt-1 block h-4 text-xs text-muted-foreground">{note}</span>
      </div>

      <ul className="flex flex-col gap-2.5">
        {features.map((feature) => (
          <li
            key={feature}
            className="flex items-start gap-2.5 text-sm leading-snug text-foreground"
          >
            <Check
              aria-hidden="true"
              strokeWidth={1.75}
              className="mt-0.5 size-4 shrink-0 text-primary"
            />
            {feature}
          </li>
        ))}
      </ul>

      {/* Beta : l'inscription n'est pas ouverte — même destination que l'appel final. */}
      <Button
        asChild
        variant={tier.recommended ? 'default' : 'secondary'}
        className="mt-auto w-full"
      >
        <Link to="/register?next=/">
          {t('marketing.pricing.cta')}
          {tier.recommended && <ArrowRight aria-hidden="true" />}
        </Link>
      </Button>
    </article>
  )
}

/**
 * Tarifs (F04) : trois formules en euros — le module de capture est un achat
 * unique, l'application s'abonne. La formule « Athlète » est mise en avant
 * (bordure accent + badge). La bascule mensuel/annuel affiche la réduction
 * annuelle ; les prix restent marqués « indicatifs » tant que F19 n'a pas
 * branché le backend.
 */
export function PricingSection() {
  const { t } = useTranslation()
  const [billing, setBilling] = useState<Billing>('annual')

  return (
    <Section
      id="tarifs"
      tabIndex={-1}
      title={t('marketing.pricing.title')}
      description={t('marketing.pricing.intro')}
      actions={
        <div className="flex flex-wrap items-center gap-2">
          <Badge variant="secondary">{t('marketing.pricing.badge')}</Badge>
          <BillingToggle billing={billing} onChange={setBilling} />
        </div>
      }
      className="mx-auto w-full max-w-(--container-marketing) scroll-mt-20 px-4 py-16 sm:px-6 sm:py-24"
    >
      <div className="grid gap-4 md:grid-cols-3">
        {TIERS.map((tier, index) => (
          <Reveal key={tier.id} delay={index * 100} className="h-full">
            <TierCard tier={tier} billing={billing} />
          </Reveal>
        ))}
      </div>
      <p className="text-center text-xs leading-relaxed text-muted-foreground">
        {t('marketing.pricing.finePrint')}
      </p>
    </Section>
  )
}
