import { useState } from 'react'
import { useTranslation } from 'react-i18next'

import { Reveal } from '@/components/motion/Reveal'
import { Section } from '@/components/Section'
import { Badge } from '@/components/ui/badge'
import { Skeleton } from '@/components/ui/skeleton'
import { useAuth } from '@/features/authentication/useAuth'
import { usePlans, useSubscriptionMe } from '@/features/subscriptions/hooks'
import { PlanCard, type StaticTier } from '@/features/subscriptions/PlanCard'
import { cn } from '@/lib/utils'

type Billing = 'monthly' | 'annual'

/**
 * Repli statique (vitrine hors-ligne, F19) : la liste vitrine reste visible
 * quand `plans` est indisponible — formules indicatives, CTA simple.
 */
const STATIC_TIERS: readonly StaticTier[] = [
  { id: 'essential', recommended: false },
  { id: 'athlete', recommended: true },
  { id: 'coach', recommended: false },
] as const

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

/**
 * Tarifs (F04/F19) : offres listées depuis `GET /plans/` — badge « Recommandé »,
 * bascule mensuel/annuel et CTA simple selon l'authentification. En cas
 * d'indisponibilité du backend, repli statique (formules indicatives, badge
 * « Offre de lancement ») — jamais un vide silencieux.
 */
export function PricingSection() {
  const { t } = useTranslation()
  const { status } = useAuth()
  const authenticated = status === 'authenticated'
  const [billing, setBilling] = useState<Billing>('annual')
  const plansQuery = usePlans()
  const meQuery = useSubscriptionMe({ enabled: authenticated })

  const backendPlans = (plansQuery.data ?? [])
    .filter((plan) => plan.is_active)
    .sort((a, b) => a.sort_order - b.sort_order)
  const isBackend = !plansQuery.isError && !plansQuery.isPending && backendPlans.length > 0
  const currentSlug = meQuery.data?.plan?.slug ?? null
  const cancelPending = meQuery.data?.subscription?.cancel_at_period_end ?? false

  return (
    <Section
      id="tarifs"
      tabIndex={-1}
      title={t('marketing.pricing.title')}
      description={t('marketing.pricing.intro')}
      actions={
        <div className="flex flex-wrap items-center gap-2">
          {!plansQuery.isPending && !isBackend ? (
            <Badge variant="secondary">{t('marketing.pricing.badge')}</Badge>
          ) : null}
          <BillingToggle billing={billing} onChange={setBilling} />
        </div>
      }
      className="mx-auto w-full max-w-(--container-marketing) scroll-mt-20 px-4 py-16 sm:px-6 sm:py-24"
    >
      {plansQuery.isPending ? (
        <div className="grid gap-4 md:grid-cols-3" aria-busy data-testid="pricing-loading">
          {[0, 1, 2].map((i) => (
            <Skeleton key={i} className="h-72 w-full rounded-(--radius-lg)" />
          ))}
        </div>
      ) : !isBackend ? (
        // Repli statique (backend indisponible) : comportement F04 initial.
        <>
          <div className="grid gap-4 md:grid-cols-3">
            {STATIC_TIERS.map((tier, index) => (
              <Reveal key={tier.id} delay={index * 100} className="h-full">
                <PlanCard plan={tier} billing={billing} authenticated={authenticated} />
              </Reveal>
            ))}
          </div>
          <p className="text-center text-xs leading-relaxed text-muted-foreground">
            {t('marketing.pricing.finePrint')}
          </p>
        </>
      ) : (
        <div className="grid gap-4 md:grid-cols-3">
          {backendPlans.map((plan, index) => (
            <Reveal key={plan.id} delay={index * 100} className="h-full">
              <PlanCard
                plan={plan}
                billing={billing}
                authenticated={authenticated}
                currentPlanSlug={currentSlug}
                cancelPending={cancelPending}
              />
            </Reveal>
          ))}
        </div>
      )}
    </Section>
  )
}
