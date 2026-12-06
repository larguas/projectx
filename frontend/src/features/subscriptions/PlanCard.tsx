import { useTranslation } from 'react-i18next'
import { Link } from 'react-router'

import { marketingAuthHref, useMarketingNext } from '@/components/marketing/useMarketingNext'
import { ArrowRight, Check } from 'lucide-react'

import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'

import { formatCents, planFeatures, planName, planTagline, type PlanRead } from './helpers'

/** Plan statique présenté par la vitrine quand le backend est indisponible. */
export interface StaticTier {
  id: string
  recommended: boolean
}

export type PlanCardPlan = PlanRead | StaticTier

export type BillingPeriod = 'monthly' | 'annual'

interface PlanCardProps {
  /** Plan backend (`PlanRead`) ou « static tier » de la vitrine. */
  plan: PlanCardPlan
  billing: BillingPeriod
  /** Authentifié ? (influence la CTA) */
  authenticated: boolean
  /** Slug de l'offre effectif courant (détermine « Offre actuelle »). */
  currentPlanSlug?: string | null
  /** Abonnement annulé en cours de période (`cancel_at_period_end`). */
  cancelPending?: boolean
  /** Déclenche le checkout — absent = rendu de la vitrine (lien simple). */
  onCheckout?: (slug: string) => void
  /** Niveau de titre de la carte (`h2` sur la page /pricing, `h3` dans la vitrine). */
  headingLevel?: 'h2' | 'h3'
}

function isBackendPlan(plan: PlanCardPlan): plan is PlanRead {
  return 'slug' in plan && 'price_monthly_cents' in plan
}

interface CtaSpec {
  label: string
  href: string | null
  onClick: (() => void) | null
}

function PlanCardHeading({
  id,
  className,
  level,
  children,
}: {
  id: string
  className: string
  level: 'h2' | 'h3'
  children: React.ReactNode
}) {
  const Tag = level
  return (
    <Tag id={id} className={className}>
      {children}
    </Tag>
  )
}

/**
 * Carte d'offre (F19) — partagée entre la vitrine et la page /pricing.
 *
 * Mode backend (`PlanRead`) : nom, tagline, prix réels, features réelles ;
 * CTA selon la session (inscription, souscription, remise en cours, offre
 * actuelle). Mode statique (vitrine hors-ligne) : formules de lancement
 * indicatives (i18n), CTA simple de la vitrine.
 */
export function PlanCard({
  plan,
  billing,
  authenticated,
  currentPlanSlug = null,
  cancelPending = false,
  onCheckout,
  headingLevel = 'h3',
}: PlanCardProps) {
  const { t, i18n } = useTranslation()
  const next = useMarketingNext()
  const lang = (i18n.resolvedLanguage ?? 'fr').startsWith('en') ? 'en' : 'fr'
  const isBackend = isBackendPlan(plan)
  const slug = isBackend ? plan.slug : plan.id
  const recommended = isBackend ? plan.is_recommended : plan.recommended
  const isAnnual = billing === 'annual'
  const hasCheckout = typeof onCheckout === 'function'

  // --- Données d'affichage --------------------------------------------------
  const name = isBackend ? planName(plan, lang) : t(`marketing.pricing.tiers.${plan.id}.name`)
  const tagline = isBackend
    ? planTagline(plan, lang)
    : t(`marketing.pricing.tiers.${plan.id}.tagline`)

  let features: string[]
  let price: string
  let perLabel: string | null
  let note: string | null = null

  if (isBackend) {
    features = planFeatures(plan, lang)
    const cents = isAnnual ? plan.price_annual_cents : plan.price_monthly_cents
    price = formatCents(cents, plan.currency, i18n.resolvedLanguage ?? 'fr-FR')
    perLabel =
      cents === 0 ? null : t(isAnnual ? 'marketing.pricing.perYear' : 'marketing.pricing.perMonth')
    note = cents === 0 ? t('marketing.pricing.freeNote') : null
  } else {
    const prefix = `marketing.pricing.tiers.${plan.id}`
    features = t(`${prefix}.features`, { returnObjects: true }) as unknown as string[]
    price = t(isAnnual ? `${prefix}.priceAnnual` : `${prefix}.priceMonthly`)
    perLabel =
      plan.id === 'essential'
        ? null
        : t(isAnnual ? 'marketing.pricing.perYear' : 'marketing.pricing.perMonth')
    note =
      plan.id === 'essential'
        ? t('marketing.pricing.freeNote')
        : isAnnual
          ? t(`${prefix}.equivalentAnnual`)
          : null
  }

  // --- CTA ------------------------------------------------------------------
  const isCurrent = isBackend && currentPlanSlug === plan.slug

  let cta: CtaSpec

  if (!isBackend) {
    // Vitrine : aucun checkout POST — lien simple.
    cta = authenticated
      ? { label: t('pricing.ctaBilling'), href: '/app/account/billing', onClick: null }
      : {
          label: t('marketing.pricing.cta'),
          href: marketingAuthHref('/register', next),
          onClick: null,
        }
  } else if (isCurrent && cancelPending) {
    cta = { label: t('pricing.ctaResume'), href: '/app/account/billing', onClick: null }
  } else if (isCurrent) {
    cta = { label: t('pricing.ctaCurrent'), href: '/app/account/billing', onClick: null }
  } else if (!authenticated) {
    cta = {
      label: t('pricing.ctaRegister'),
      href: marketingAuthHref('/register', next),
      onClick: null,
    }
  } else if (hasCheckout) {
    cta = {
      label: currentPlanSlug
        ? t('pricing.ctaSwitch', { name: planName(plan, lang) })
        : t('pricing.ctaSubscribe'),
      href: null,
      onClick: () => onCheckout?.(slug),
    }
  } else {
    cta = { label: t('pricing.ctaBilling'), href: '/app/account/billing', onClick: null }
  }

  return (
    <article
      aria-labelledby={`${slug}-title`}
      className={cn(
        'relative flex h-full flex-col gap-5 rounded-(--radius-lg) border bg-card p-6',
        recommended ? 'border-primary/50 shadow-card' : 'border-border/70',
      )}
    >
      {recommended ? (
        <Badge variant="primary" className="absolute -top-3 left-1/2 -translate-x-1/2">
          {t('marketing.pricing.recommended')}
        </Badge>
      ) : null}

      <div className="flex flex-col gap-1">
        <PlanCardHeading
          id={`${slug}-title`}
          className="text-lg font-semibold tracking-tight text-foreground"
          level={headingLevel}
        >
          {name}
        </PlanCardHeading>
        {tagline ? (
          <p className="text-sm leading-relaxed text-muted-foreground">{tagline}</p>
        ) : null}
      </div>

      <div className="flex flex-col">
        <div className="flex items-baseline gap-1.5">
          <span className="text-title font-semibold tracking-tight text-foreground">{price}</span>
          {perLabel ? <span className="text-sm text-muted-foreground">{perLabel}</span> : null}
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

      <Button
        asChild={cta.href !== null}
        variant={recommended ? 'default' : 'secondary'}
        className="mt-auto w-full"
        onClick={cta.onClick ?? undefined}
      >
        {cta.href !== null ? (
          <Link to={cta.href}>
            {cta.label}
            <ArrowRight aria-hidden="true" />
          </Link>
        ) : (
          <>
            {cta.label}
            <ArrowRight aria-hidden="true" />
          </>
        )}
      </Button>
    </article>
  )
}
