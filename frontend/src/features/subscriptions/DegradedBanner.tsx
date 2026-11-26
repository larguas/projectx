import { useTranslation } from 'react-i18next'
import { Link } from 'react-router'
import { AlertTriangle } from 'lucide-react'

import { useAuth } from '@/features/authentication/useAuth'

import { DEGRADED_STATUSES } from './helpers'
import { useSubscriptionMe } from './hooks'

/**
 * Bannière de dégradation (F19) : abonnement impayé, annulé ou expiré.
 * Les données restent consultables — la bannière le rappelle ; elle ne ferme
 * pas et n'offre aucun bouton de fermeture. Fail-open silencieusement :
 * erreur de chargement → rien d'affiché.
 */
export function DegradedBanner() {
  const { t } = useTranslation()
  const { status } = useAuth()
  const authenticated = status === 'authenticated'
  const { data: me, isError } = useSubscriptionMe({ enabled: authenticated })

  if (!authenticated || isError) return null

  const effectiveStatus = me?.subscription?.effective_status
  if (
    !me ||
    !me.needs_upgrade ||
    !effectiveStatus ||
    !DEGRADED_STATUSES.includes(effectiveStatus)
  ) {
    return null
  }

  const linkTo = authenticated ? '/app/settings/billing' : '/pricing'

  return (
    <div
      role="status"
      className="flex flex-col gap-2 border-b border-border/60 bg-warning/10 px-4 py-3 sm:flex-row sm:items-center sm:justify-between sm:px-6"
    >
      <div className="flex items-start gap-3">
        <AlertTriangle className="mt-0.5 size-4 shrink-0 text-warning" aria-hidden />
        <div>
          <p className="text-sm font-medium text-warning">{t('billing.degraded.title')}</p>
          <p className="text-sm text-foreground">
            {t('billing.degraded.message', { status: t(`billing.status.${effectiveStatus}`) })}
          </p>
        </div>
      </div>
      <Link
        to={linkTo}
        className="w-fit shrink-0 rounded-lg border border-warning/50 px-3 py-1.5 text-sm font-medium text-warning transition-colors duration-(--duration-fast) hover:bg-warning/10 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
      >
        {t('billing.degraded.link')}
      </Link>
    </div>
  )
}
