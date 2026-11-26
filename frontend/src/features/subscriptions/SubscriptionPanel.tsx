import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router'
import { toast } from 'sonner'
import { CreditCard, Inbox } from 'lucide-react'

import { ApiError } from '@/api/client'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Skeleton } from '@/components/ui/skeleton'
import { ErrorState } from '@/components/ErrorState'
import { EmptyState } from '@/components/EmptyState'

import { type SubscriptionRead } from './billingApi'
import { DEGRADED_STATUSES, formatDate, planName } from './helpers'
import { useCancelSubscription, useResumeSubscription, useSubscriptionMe } from './hooks'
import { QuotaGauge } from './QuotaGauge'

/** Statut → variant. */
function statusVariant(status: string) {
  switch (status) {
    case 'active':
      return 'success' as const
    case 'trialing':
    case 'past_due':
      return 'warning' as const
    case 'canceled':
    case 'expired':
      return 'destructive' as const
    default:
      return 'secondary' as const
  }
}

/** Badge de statut de l'abonnement (trialing / active / past_due / canceled / expired). */
function StatusBadge({ status }: { status: string }) {
  const { t } = useTranslation()
  return (
    <Badge variant={statusVariant(status)}>
      {t(`billing.status.${status}`, { defaultValue: status })}
    </Badge>
  )
}

/** Ligne de période : début → fin, avec renouvellement ou annulation prévue. */
function PeriodLine({ subscription }: { subscription: SubscriptionRead }) {
  const { t, i18n } = useTranslation()
  const locale = i18n.resolvedLanguage ?? 'fr'
  const start = formatDate(subscription.current_period_start, locale)
  const end = formatDate(subscription.current_period_end, locale)

  const lines: string[] = []
  if (start && end) lines.push(t('billing.offerCard.period', { start, end }))
  else if (start) lines.push(t('billing.offerCard.periodFrom', { start }))

  const isActive = subscription.status === 'active' || subscription.status === 'trialing'
  if (isActive && !subscription.cancel_at_period_end) {
    if (end) lines.push(t('billing.offerCard.renews', { date: end }))
  } else if (subscription.cancel_at_period_end) {
    if (end) lines.push(t('billing.offerCard.cancels', { date: end }))
  } else if (end) {
    lines.push(t('billing.offerCard.ended', { date: end }))
  }

  if (lines.length === 0) return null

  return (
    <dl className="flex flex-col gap-1">
      {lines.map((line) => (
        <p key={line} className="text-sm text-muted-foreground">
          {line}
        </p>
      ))}
    </dl>
  )
}

/**
 * Panneau de l'abonnement (F19) : offre actuelle, quotas, actions
 * (annulation confirmée / reprise). Rendu après la garde d'authentification.
 */
export function SubscriptionPanel() {
  const { t, i18n } = useTranslation()
  const locale = i18n.resolvedLanguage ?? 'fr'
  const lang = locale.startsWith('en') ? ('en' as const) : ('fr' as const)

  const { data: me, isPending, isError, refetch } = useSubscriptionMe()
  const cancelMutation = useCancelSubscription()
  const resumeMutation = useResumeSubscription()
  const [cancelOpen, setCancelOpen] = useState(false)
  const [resumeError, setResumeError] = useState<string | null>(null)
  const [actionError, setActionError] = useState<string | null>(null)

  const subscription = me?.subscription ?? null
  const needsConfirm =
    subscription !== null &&
    ['active', 'trialing', 'past_due'].includes(subscription.status) &&
    !subscription.cancel_at_period_end
  const canResume =
    subscription !== null &&
    (subscription.cancel_at_period_end ||
      subscription.status === 'canceled' ||
      subscription.status === 'expired')
  const degraded = subscription ? DEGRADED_STATUSES.includes(subscription.effective_status) : false

  const onConfirmCancel = async () => {
    setActionError(null)
    try {
      await cancelMutation.mutateAsync()
      toast(t('billing.cancelSuccessToast'))
      setCancelOpen(false)
    } catch (error) {
      setActionError(
        error instanceof ApiError && error.status === 0
          ? t('auth.errors.network')
          : t('auth.errors.server'),
      )
    }
  }

  const onResume = async () => {
    setResumeError(null)
    try {
      await resumeMutation.mutateAsync()
      toast(t('billing.resumeSuccessToast'))
    } catch (error) {
      setResumeError(
        error instanceof ApiError && error.status === 409
          ? t('billing.resumeConflict')
          : error instanceof ApiError && error.status === 0
            ? t('auth.errors.network')
            : t('auth.errors.server'),
      )
    }
  }

  if (isPending) {
    return (
      <div className="flex flex-col gap-6" aria-busy data-testid="subscription-loading">
        <Card>
          <CardHeader>
            <Skeleton className="h-5 w-1/3" />
            <Skeleton className="h-4 w-2/3" />
          </CardHeader>
          <CardContent className="space-y-3">
            <Skeleton className="h-6 w-1/2" />
            <Skeleton className="h-4 w-3/4" />
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <Skeleton className="h-5 w-1/3" />
          </CardHeader>
          <CardContent className="grid gap-3 sm:grid-cols-3">
            <Skeleton className="h-20 w-full" />
            <Skeleton className="h-20 w-full" />
            <Skeleton className="h-20 w-full" />
          </CardContent>
        </Card>
      </div>
    )
  }

  if (isError || !me) {
    return (
      <ErrorState
        title={t('billing.errorTitle')}
        message={t('billing.errorMessage')}
        onRetry={() => void refetch()}
      />
    )
  }

  const quotas = me.quotas

  return (
    <div className="flex flex-col gap-6">
      <p className="max-w-prose text-sm text-muted-foreground">{t('billing.description')}</p>
      {subscription === null ? (
        <Card>
          <CardContent className="py-10">
            <EmptyState
              icon={Inbox}
              title={t('billing.emptyTitle')}
              message={t('billing.emptyMessage')}
            />
            <div className="mt-5 flex justify-center">
              <Button asChild>
                <Link to="/pricing">{t('billing.emptyCta')}</Link>
              </Button>
            </div>
          </CardContent>
        </Card>
      ) : (
        <Card>
          <CardHeader>
            <CardTitle className="flex flex-wrap items-center gap-2">
              {planName(me.plan, lang)}
              {me.plan.is_recommended ? (
                <Badge variant="primary">{t('marketing.pricing.recommended')}</Badge>
              ) : null}
              <StatusBadge status={subscription.effective_status} />
            </CardTitle>
            <CardDescription>{t('billing.offerCardTitle')}</CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col gap-3">
            <PeriodLine subscription={subscription} />
            {degraded ? (
              <p role="status" className="text-sm text-warning">
                {t('billing.degradedNotice')}
              </p>
            ) : null}
          </CardContent>
        </Card>
      )}

      {/* Quotas (F19) : affichage + avertissement, jamais de blocage. */}
      <Card>
        <CardHeader>
          <CardTitle>{t('billing.quotaTitle')}</CardTitle>
          <CardDescription>{t('billing.quotaDescription')}</CardDescription>
        </CardHeader>
        <CardContent className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          <QuotaGauge
            label={t('billing.gauges.athletesTitle')}
            used={quotas.athletes.used}
            limit={quotas.athletes.limit}
          />
          <QuotaGauge
            label={t('billing.gauges.sessionsTitle')}
            used={quotas.sessions_this_month.used}
            limit={quotas.sessions_this_month.limit}
          />
          <QuotaGauge
            label={t('billing.gauges.storageTitle')}
            used={quotas.storage_mb.used}
            limit={quotas.storage_mb.limit}
            unit="mb"
          />
        </CardContent>
      </Card>

      {/* Actions */}
      {subscription !== null ? (
        <Card>
          <CardHeader>
            <CardTitle>{t('billing.actionsTitle')}</CardTitle>
          </CardHeader>
          <CardContent className="flex flex-col gap-4">
            {actionError ? (
              <p role="alert" className="text-sm text-destructive">
                {actionError}
              </p>
            ) : null}
            <div className="flex flex-wrap items-center gap-3">
              {needsConfirm ? (
                <Button variant="destructive" onClick={() => setCancelOpen(true)}>
                  <CreditCard aria-hidden="true" />
                  {t('billing.cancelButton')}
                </Button>
              ) : null}
              {canResume ? (
                <Button
                  variant={subscription.cancel_at_period_end ? 'default' : 'secondary'}
                  onClick={() => void onResume()}
                  disabled={resumeMutation.isPending}
                >
                  {resumeMutation.isPending
                    ? t('billing.resumeLoading')
                    : t('billing.resumeButton')}
                </Button>
              ) : null}
              <Button variant="secondary" asChild>
                <Link to="/pricing">{t('billing.changeOffer')}</Link>
              </Button>
            </div>
            {subscription.status === 'expired' || subscription.status === 'canceled' ? (
              <p className="text-sm text-muted-foreground">{t('billing.offerEnded')}</p>
            ) : null}
            {resumeError ? (
              <div role="alert" className="flex flex-col gap-1">
                <p className="text-sm text-destructive">{resumeError}</p>
                <Link
                  to="/pricing"
                  className="w-fit text-sm font-medium text-primary underline-offset-4 hover:underline"
                >
                  {t('billing.resumeErrorLink')}
                </Link>
              </div>
            ) : null}
          </CardContent>
        </Card>
      ) : null}

      {/* Confirmation d'annulation. */}
      <Dialog open={cancelOpen} onOpenChange={(open) => !open && setCancelOpen(false)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t('billing.cancelConfirmTitle')}</DialogTitle>
            <DialogDescription>
              {subscription?.current_period_end
                ? t('billing.cancelConfirmMessage', {
                    date:
                      formatDate(subscription.current_period_end, locale) ??
                      subscription.current_period_end,
                  })
                : t('billing.cancelConfirmMessageNoDate')}
            </DialogDescription>
          </DialogHeader>
          {actionError ? (
            <p role="alert" className="text-sm text-destructive">
              {actionError}
            </p>
          ) : null}
          <DialogFooter>
            <Button
              variant="ghost"
              onClick={() => setCancelOpen(false)}
              disabled={cancelMutation.isPending}
            >
              {t('billing.cancelDialogCancel')}
            </Button>
            <Button
              variant="destructive"
              onClick={() => void onConfirmCancel()}
              disabled={cancelMutation.isPending}
            >
              {cancelMutation.isPending
                ? t('billing.cancelLoading')
                : t('billing.cancelConfirmButton')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
