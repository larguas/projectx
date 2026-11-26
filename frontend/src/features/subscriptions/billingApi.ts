import { api, unwrap, toApiError, ApiError } from '@/api/client'
import type { components } from '@/api/schema'

type PlanRead = components['schemas']['PlanRead']
type SubscriptionMe = components['schemas']['SubscriptionMe']
type SubscriptionRead = components['schemas']['SubscriptionRead']
type SubscriptionEffectivePlan = components['schemas']['SubscriptionEffectivePlan']
type Quota = components['schemas']['Quota']
type CheckoutResponse = components['schemas']['CheckoutResponse']
type BillingPeriod = components['schemas']['BillingPeriodEnum']

type ApiResult<TData> = { data?: TData; error?: unknown; response: Response }

/**
 * Appelle un endpoint et renvoie les données typées. Réponse non 2xx ou corps
 * absent → `ApiError` (via `unwrap`) ; échec réseau → `ApiError` 0.
 */
async function call<TData>(fn: () => Promise<ApiResult<TData>>): Promise<TData> {
  let result: ApiResult<TData>
  try {
    result = await fn()
  } catch {
    throw ApiError.network()
  }
  const data = unwrap(result)
  if (data === undefined) throw toApiError(result.response.status, result.error)
  return data
}

/** Liste publique des offres (`GET /plans/`, sans authentification). */
export function listPlans(): Promise<PlanRead[]> {
  return call(() => api.GET('/api/v1/plans/'))
}

/** Droits effectifs de l'utilisateur connecté (`GET /subscriptions/me/`). */
export function getSubscriptionMe(): Promise<SubscriptionMe> {
  return call(() => api.GET('/api/v1/subscriptions/me/'))
}

/**
 * Dépôt vers la page hébergée du prestataire (`POST /subscriptions/checkout/`).
 * 503 = `billing_not_configured` (prestataire absent) : l'appelant affiche le
 * message honnête, sans faux lien.
 */
export function startCheckout(
  planSlug: string,
  billingPeriod: BillingPeriod,
): Promise<CheckoutResponse> {
  return call(() =>
    api.POST('/api/v1/subscriptions/checkout/', {
      body: { plan: planSlug, billing_period: billingPeriod },
    }),
  )
}

/** Annulation de l'abonnement (`POST /subscriptions/cancel/`, idempotente). */
export function cancelSubscription(): Promise<SubscriptionMe> {
  return call(() => api.POST('/api/v1/subscriptions/cancel/'))
}

/** Reprise d'un abonnement (`POST /subscriptions/resume/`). */
export function resumeSubscription(): Promise<SubscriptionMe> {
  return call(() => api.POST('/api/v1/subscriptions/resume/'))
}

export type {
  BillingPeriod,
  CheckoutResponse,
  PlanRead,
  Quota,
  SubscriptionEffectivePlan,
  SubscriptionMe,
  SubscriptionRead,
}
