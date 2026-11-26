import { useTranslation } from 'react-i18next'

import { Skeleton } from '@/components/ui/skeleton'
import { useAuth } from '@/features/authentication/useAuth'

import { useEntitlements } from './useEntitlements'
import { UpgradePrompt } from './UpgradePrompt'

interface RequireEntitlementProps {
  /** Clé d'entitlement requise (ex. « analytics »). */
  entitlement: string
  children: React.ReactNode
  /** Repli personnalisé ; défaut : UpgradePrompt. */
  fallback?: React.ReactNode
}

/**
 * Garde de droit (F19) : rend les enfants si l'entitlement est présent.
 * - chargement → squelette ;
 * - entitlement absent → `fallback` (défaut : UpgradePrompt) ;
 * - erreur → repli HONNÊTE « Vérification des droits impossible » — jamais un faux accès.
 */
export function RequireEntitlement({ entitlement, children, fallback }: RequireEntitlementProps) {
  const { t } = useTranslation()
  const { status } = useAuth()
  const authenticated = status === 'authenticated'
  const { isLoading, isError, has } = useEntitlements({ enabled: authenticated })

  if (!authenticated) {
    return (
      fallback ?? (
        <UpgradePrompt
          title={t('billing.entitlement.title')}
          message={t('billing.entitlement.message', { entitlement })}
        />
      )
    )
  }

  if (isLoading) {
    return (
      <div aria-busy role="status" className="flex flex-col gap-3">
        <Skeleton className="h-5 w-2/3" />
        <Skeleton className="h-4 w-1/2" />
        <Skeleton className="h-24 w-full" />
      </div>
    )
  }

  if (isError) {
    return (
      fallback ?? (
        <div
          role="status"
          className="flex flex-col items-center gap-2 rounded-lg border border-border bg-card/50 px-6 py-8 text-center"
        >
          <p className="text-sm font-medium text-foreground">
            {t('billing.entitlementError.title')}
          </p>
          <p className="max-w-prose text-sm text-muted-foreground">
            {t('billing.entitlementError.message')}
          </p>
        </div>
      )
    )
  }

  if (!has(entitlement)) {
    return (
      fallback ?? (
        <UpgradePrompt
          title={t('billing.entitlement.title')}
          message={t('billing.entitlement.message', { entitlement })}
        />
      )
    )
  }

  return <>{children}</>
}
