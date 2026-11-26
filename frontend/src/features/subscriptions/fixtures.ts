/**
 * Données de test F19 — objets alignés sur les schémas OpenAPI générés.
 * Uniquement importés par les tests ; aucune donnée réelle ici.
 */
import type { PlanRead, SubscriptionMe, SubscriptionRead } from './billingApi'

export const PLANS: PlanRead[] = [
  {
    id: 'b9508fb1-4315-4020-ae91-7a4b0f49f1d9',
    slug: 'essential',
    name: { fr: 'Essentiel', en: 'Essential' },
    tagline: { fr: '3 séances par mois', en: '3 sessions per month' },
    features: {
      fr: ['3 séances par mois', 'Lecture de vos données', '3 sportifs au maximum'],
      en: ['3 sessions per month', 'Your data read access', 'Up to 3 athletes'],
    },
    entitlements: ['basic'],
    price_monthly_cents: 0,
    price_annual_cents: 0,
    currency: 'EUR',
    is_recommended: false,
    is_active: true,
    max_athletes: 3,
    max_sessions_per_month: 3,
    max_storage_mb: 100,
    sort_order: 1,
  },
  {
    id: '36cd8c85-54b1-4c71-900e-3e11389cb36e',
    slug: 'athlete',
    name: { fr: 'Athlète', en: 'Athlete' },
    tagline: {
      fr: '9,90 €/mois ou 79 €/an — recommandé',
      en: '€9.90/month or €79/year — recommended',
    },
    features: {
      fr: [
        'Analyses et qualité',
        'Insights et assistant',
        'Sportifs illimités',
        '1 Go de stockage',
      ],
      en: ['Analytics and quality', 'Insights and assistant', 'Unlimited athletes', '1 GB storage'],
    },
    entitlements: ['basic', 'analytics', 'insights'],
    price_monthly_cents: 990,
    price_annual_cents: 7900,
    currency: 'EUR',
    is_recommended: true,
    is_active: true,
    max_athletes: null,
    max_sessions_per_month: null,
    max_storage_mb: 1024,
    sort_order: 2,
  },
  {
    id: '631f5ada-b7e4-492c-8eee-9e2783d44e7b',
    slug: 'coach',
    name: { fr: 'Coach', en: 'Coach' },
    tagline: {
      fr: '29 €/mois ou 239 €/an — jusqu’à 5 athlètes',
      en: '€29/month or €239/year — up to 5 athletes',
    },
    features: {
      fr: ['Espace coach', 'Analyses et qualité', 'Insights et assistant', 'Jusqu’à 5 athlètes'],
      en: ['Coach space', 'Analytics and quality', 'Insights and assistant', 'Up to 5 athletes'],
    },
    entitlements: ['basic', 'analytics', 'insights', 'coach'],
    price_monthly_cents: 2900,
    price_annual_cents: 23900,
    currency: 'EUR',
    is_recommended: false,
    is_active: true,
    max_athletes: 5,
    max_sessions_per_month: null,
    max_storage_mb: 5120,
    sort_order: 3,
  },
]

export function makeSubscription(overrides: Partial<SubscriptionRead> = {}): SubscriptionRead {
  return {
    id: 'aaaaaaaa-1111-4111-8111-111111111111',
    status: 'active',
    effective_status: 'active',
    billing_period: 'annual',
    current_period_start: '2026-11-01T00:00:00Z',
    current_period_end: '2026-12-01T00:00:00Z',
    cancel_at_period_end: false,
    canceled_at: null,
    provider: 'stripe',
    plan: { slug: 'athlete', name: { fr: 'Athlète', en: 'Athlete' } },
    ...overrides,
  }
}

export function makeSubscriptionMe(overrides: Partial<SubscriptionMe> = {}): SubscriptionMe {
  const subscription =
    overrides.subscription === undefined ? makeSubscription() : overrides.subscription
  const plan = PLANS[1]!
  return {
    subscription,
    plan: {
      slug: plan.slug,
      name: plan.name,
      price_monthly_cents: plan.price_monthly_cents,
      price_annual_cents: plan.price_annual_cents,
      currency: plan.currency,
      is_recommended: plan.is_recommended,
      // Le schéma OpenAPI type `entitlements` en `unknown` ; dans les fixtures
      // c’est toujours une liste de chaînes stable.
      entitlements: plan.entitlements as string[],
      features: plan.features,
      max_athletes: plan.max_athletes,
      max_sessions_per_month: plan.max_sessions_per_month,
      max_storage_mb: plan.max_storage_mb,
    },
    entitlements: ['basic', 'analytics', 'insights'],
    is_subscribed: true,
    needs_upgrade: false,
    quotas: {
      athletes: { used: 2, limit: null },
      sessions_this_month: { used: 12, limit: 50 },
      storage_mb: { used: 512, used_bytes: 512 * 1024 * 1024, limit: 1024 },
    },
    ...overrides,
  }
}
