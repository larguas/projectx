import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router'

import { ApiError } from '@/api/client'
import { Reveal } from '@/components/motion/Reveal'
import { Seo } from '@/components/marketing/Seo'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { useAuth } from '@/features/authentication/useAuth'
import { usePlans, useStartCheckout, useSubscriptionMe } from '@/features/subscriptions/hooks'
import { PlanCard, type BillingPeriod } from '@/features/subscriptions/PlanCard'
import { cn } from '@/lib/utils'

/** Bascule mensuel/annuel (état local, comme sur la vitrine). */
function BillingToggle({
  billing,
  onChange,
}: {
  billing: BillingPeriod
  onChange: (billing: BillingPeriod) => void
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
 * Page tarifs (F19) : offres listées depuis `GET /plans/`. L'utilisateur
 * connecté voit la carte du plan effectif marquée « Offre actuelle » et le
 * bouton lance le checkout du prestataire (503 → message honnête).
 */
export function PricingPage() {
  const { t } = useTranslation()
  const { status } = useAuth()
  const authenticated = status === 'authenticated'
  const [billing, setBilling] = useState<BillingPeriod>('annual')
  const checkout = useStartCheckout()

  const plansQuery = usePlans()
  const meQuery = useSubscriptionMe({ enabled: authenticated })

  const plans = (plansQuery.data ?? [])
    .filter((plan) => plan.is_active)
    .sort((a, b) => a.sort_order - b.sort_order)
  const currentSlug = meQuery.data?.plan?.slug ?? null
  const cancelPending = meQuery.data?.subscription?.cancel_at_period_end ?? false

  // Le succès du checkout redirige vers la page hébergée du prestataire.
  useEffect(() => {
    if (checkout.isSuccess && checkout.data?.checkout_url) {
      window.location.assign(checkout.data.checkout_url)
    }
  }, [checkout.isSuccess, checkout.data])

  const handleCheckout = (slug: string) => {
    checkout.reset()
    checkout.mutate({ plan: slug, billingPeriod: billing })
  }

  const checkoutError = checkout.error
  const notConfigured =
    checkoutError instanceof ApiError && checkoutError.code === 'billing_not_configured'

  return (
    <>
      <Seo title={t('pricing.title')} description={t('pricing.intro')} />
      <div className="mx-auto flex w-full max-w-(--container-marketing) flex-col gap-10 px-4 py-12 sm:px-6 sm:py-16">
        <header className="flex flex-wrap items-end justify-between gap-x-6 gap-y-4">
          <div className="flex min-w-0 flex-col gap-1.5">
            <h1 className="text-heading font-semibold tracking-tight text-foreground">
              {t('pricing.title')}
            </h1>
            <p className="max-w-prose text-sm text-muted-foreground">{t('pricing.intro')}</p>
          </div>
          <BillingToggle billing={billing} onChange={setBilling} />
        </header>

        <div className="mt-10">
          {plansQuery.isPending ? (
            <div className="grid gap-4 md:grid-cols-3" aria-busy data-testid="pricing-loading">
              {[0, 1, 2].map((i) => (
                <div
                  key={i}
                  className="flex h-64 flex-col gap-4 rounded-(--radius-lg) border border-border/70 bg-card p-6"
                >
                  <Skeleton className="h-4 w-1/3" />
                  <Skeleton className="h-8 w-1/2" />
                  <Skeleton className="h-4 w-2/3" />
                  <Skeleton className="h-4 w-1/2" />
                  <Skeleton className="mt-auto h-10 w-full rounded-full" />
                </div>
              ))}
            </div>
          ) : plansQuery.isError ? (
            <div
              role="alert"
              className="flex flex-col items-center gap-3 rounded-lg border border-border bg-card/50 px-6 py-12 text-center"
            >
              <p className="text-subheading font-semibold text-foreground">
                {t('pricing.loadErrorTitle')}
              </p>
              <p className="max-w-prose text-sm text-muted-foreground">
                {t('pricing.loadErrorMessage')}
              </p>
              <button
                type="button"
                className="text-sm font-medium text-primary underline-offset-4 hover:underline"
                onClick={() => void plansQuery.refetch()}
              >
                {t('common.retry')}
              </button>
            </div>
          ) : plans.length === 0 ? (
            <div
              role="status"
              className="flex flex-col items-center gap-3 rounded-lg border border-dashed border-border bg-card/50 px-6 py-12 text-center"
            >
              <p className="text-subheading font-semibold text-foreground">
                {t('pricing.emptyTitle')}
              </p>
              <p className="max-w-prose text-sm text-muted-foreground">
                {t('pricing.emptyMessage')}
              </p>
            </div>
          ) : (
            <>
              <div className="grid gap-4 md:grid-cols-3">
                {plans.map((plan, index) => (
                  <Reveal key={plan.id} delay={index * 100} className="h-full">
                    <PlanCard
                      plan={plan}
                      billing={billing}
                      authenticated={authenticated}
                      currentPlanSlug={currentSlug}
                      cancelPending={cancelPending}
                      onCheckout={authenticated ? handleCheckout : undefined}
                      headingLevel="h2"
                    />
                  </Reveal>
                ))}
              </div>
              {authenticated && checkoutError ? (
                <div role="alert" className="mt-6 flex flex-col items-center gap-2 text-center">
                  <p className="text-sm font-medium">
                    {notConfigured
                      ? t('pricing.notConfiguredTitle')
                      : t('pricing.checkoutErrorTitle')}
                  </p>
                  <p className="max-w-prose text-sm text-muted-foreground">
                    {notConfigured
                      ? t('pricing.notConfiguredMessage')
                      : t('pricing.checkoutErrorMessage')}
                  </p>
                  <Button variant="secondary" size="sm" asChild>
                    <Link to="/app/settings/billing">{t('pricing.notConfiguredLink')}</Link>
                  </Button>
                </div>
              ) : null}
              <p className="mt-6 text-center text-xs leading-relaxed text-muted-foreground">
                {t('pricing.finePrint')}
              </p>
            </>
          )}
        </div>
      </div>
    </>
  )
}
