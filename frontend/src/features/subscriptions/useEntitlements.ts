import { useMemo } from 'react'

import { useSubscriptionMe } from './hooks'
import type { SubscriptionEffectivePlan, SubscriptionMe } from './billingApi'

export interface UseEntitlementsResult {
  /** Chargement au premier rendu. */
  isLoading: boolean
  isError: boolean
  /** Payload `me` complet (plan effectif + entitlements + quotas). */
  me: SubscriptionMe | undefined
  /** Ensemble des entitlements effectifs du compte. */
  entitlements: Set<string>
  /** Vrai si l'entitlement est présent (affichage seul, jamais de blocage serveur). */
  has: (key: string) => boolean
  /** Plan effectif affiché (repli serveur : plan gratuit « essential »). */
  plan: SubscriptionEffectivePlan | undefined
  /** Statut effectif de l'abonnement (`trialing`, `active`, `past_due`, …). */
  effectiveStatus: string | undefined
  needsUpgrade: boolean
  isSubscribed: boolean
}

/**
 * Droits effectifs de l'utilisateur connecté (F19). Dérivé de
 * `useSubscriptionMe()` : affiché tel quel, jamais recalculé. Le serveur reste
 * l'autorité sur ce qui est accessible.
 */
export function useEntitlements(options?: { enabled?: boolean }): UseEntitlementsResult {
  const { data: me, isPending, isError } = useSubscriptionMe(options)

  const entitlements = useMemo(() => new Set(me?.entitlements ?? []), [me])

  return {
    isLoading: isPending,
    isError,
    me,
    entitlements,
    has: (key: string) => entitlements.has(key),
    plan: me?.plan,
    effectiveStatus: me?.subscription?.effective_status,
    needsUpgrade: me?.needs_upgrade ?? false,
    isSubscribed: me?.is_subscribed ?? false,
  }
}
