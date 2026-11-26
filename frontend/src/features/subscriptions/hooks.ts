/**
 * F19 — Hooks TanStack Query des abonnements et des droits.
 *
 * État serveur = TanStack Query (clés centralisées) ; les mutations invalident
 * la section `subscriptions` pour rafraîchir les droits affichés.
 */

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'

import { queryKeys } from '@/api/queryKeys'

import {
  cancelSubscription,
  getSubscriptionMe,
  listPlans,
  resumeSubscription,
  startCheckout,
  type BillingPeriod,
} from './billingApi'

/** Liste publique des offres (`GET /plans/`). Cache utile : les tarifs bougent rarement. */
export function usePlans() {
  return useQuery({
    queryKey: queryKeys.subscriptions.plans(),
    queryFn: listPlans,
    staleTime: 5 * 60 * 1000,
  })
}

/** Droits effectifs de l'utilisateur connecté (`GET /subscriptions/me/`). */
export function useSubscriptionMe(options?: { enabled?: boolean }) {
  return useQuery({
    queryKey: queryKeys.subscriptions.me(),
    queryFn: getSubscriptionMe,
    staleTime: 30_000,
    enabled: options?.enabled ?? true,
  })
}

/** Départ vers la page hébergée du prestataire (jamais de donnée de paiement locale). */
export function useStartCheckout() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: ({ plan, billingPeriod }: { plan: string; billingPeriod: BillingPeriod }) =>
      startCheckout(plan, billingPeriod),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.subscriptions.all })
    },
  })
}

/** Annulation de l'abonnement (idempotente côté serveur). */
export function useCancelSubscription() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: cancelSubscription,
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.subscriptions.all })
    },
  })
}

/** Reprise d'un abonnement (idempotente côté serveur). */
export function useResumeSubscription() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: resumeSubscription,
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.subscriptions.all })
    },
  })
}
