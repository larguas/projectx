import type { components } from '@/api/schema'

type PlanRead = components['schemas']['PlanRead']
type SubscriptionEffectivePlan = components['schemas']['SubscriptionEffectivePlan']

/**
 * Formatage d'un prix en centimes vers un libellé monétaire (ex. « 9,90 € »).
 * Les montants entiers (ex. « 0 € », « 79 € ») sont affichés sans décimales ;
 * les montants fractionnaires avec 2 décimales (« 9,90 € »).
 */
export function formatCents(cents: number, currency: string, locale?: string): string {
  const isWhole = cents % 100 === 0
  return new Intl.NumberFormat(locale || 'fr-FR', {
    style: 'currency',
    currency,
    minimumFractionDigits: isWhole ? 0 : 2,
    maximumFractionDigits: 2,
  }).format(cents / 100)
}

/**
 * Extrait les features d'un plan, validé caractère par caractère.
 * Le schéma généré type les features en `unknown` (backend : {"fr": [...], "en": [...]}
 * ou liste unique) ; on ne renvoie jamais de valeur non string. La langue demandée
 * est prioritaire, puis le français, puis toute autre langue disponible.
 */
export function planFeatures(
  plan: { features: unknown } | null | undefined,
  lang: 'fr' | 'en',
): string[] {
  if (
    plan?.features === null ||
    typeof plan?.features !== 'object' ||
    Array.isArray(plan.features)
  ) {
    return []
  }
  const features = plan.features as Record<string, unknown>
  for (const key of [lang, 'fr', 'en'] as const) {
    const list = features[key]
    if (Array.isArray(list)) {
      const strings = list.filter((item): item is string => typeof item === 'string')
      if (strings.length > 0) return strings
    }
  }
  return []
}

/**
 * Extrait l'accroche d'un plan, validée caractère par caractère.
 * Le schéma généré type `tagline` en `unknown` (backend : dict par langue).
 * La langue demandée est prioritaire, puis le français, puis toute autre langue.
 */
export function planTagline(
  plan: { tagline: unknown } | null | undefined,
  lang: 'fr' | 'en',
): string {
  if (plan?.tagline === null || typeof plan?.tagline !== 'object' || Array.isArray(plan.tagline)) {
    return ''
  }
  const tagline = plan.tagline as Record<string, unknown>
  for (const key of [lang, 'fr', 'en'] as const) {
    const value = tagline[key]
    if (typeof value === 'string' && value.length > 0) return value
  }
  return ''
}

/**
 * Extrait le nom affiché d'un plan, validé caractère par caractère.
 * Le schéma généré type `name` en `unknown` (backend : dict par langue).
 * La langue demandée est prioritaire, puis le français, puis toute autre langue.
 */
export function planName(plan: { name: unknown } | null | undefined, lang: 'fr' | 'en'): string {
  if (plan?.name === null || typeof plan?.name !== 'object' || Array.isArray(plan.name)) {
    return ''
  }
  const name = plan.name as Record<string, unknown>
  for (const key of [lang, 'fr', 'en'] as const) {
    const value = name[key]
    if (typeof value === 'string' && value.length > 0) return value
  }
  return ''
}

/**
 * Extrait les entitlements d'un plan EFFECTIF (`me.plan.entitlements`, typé
 * `string[]` par le schéma) avec validation défensive.
 */
export function effectiveEntitlements(
  plan: SubscriptionEffectivePlan | null | undefined,
): string[] {
  if (!plan || !Array.isArray(plan.entitlements)) return []
  return plan.entitlements.filter((item): item is string => typeof item === 'string')
}

/** Date formatée (dateStyle medium) — renvoie `null` sur entrée invalide. */
export function formatDate(value: string | null | undefined, locale: string): string | null {
  if (!value) return null
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return null
  return new Intl.DateTimeFormat(locale, { dateStyle: 'medium' }).format(date)
}

/** Progression (0–100) d'un quota ; 100 à la limite atteinte ou dépassée. */
export function quotaPercent(used: number, limit: number | null): number {
  if (limit === null || limit <= 0) return used > 0 ? 100 : 0
  return Math.min(100, Math.round((used / limit) * 100))
}

/** Limite de stockage en Mo → libellé « 1 Go » / « 512 Mo » (unité selon langue). */
export function formatStorage(mb: number, locale: string): string {
  const isFr = locale.startsWith('fr')
  if (mb >= 1024) {
    const gb = mb / 1024
    const formatted = gb % 1 === 0 ? String(gb) : gb.toFixed(1).replace('.', ',')
    return `${formatted} ${isFr ? 'Go' : 'GB'}`
  }
  return `${mb} ${isFr ? 'Mo' : 'MB'}`
}

/** Rôles métier du statut d'abonnement (affichage uniquement). */
export type SubscriptionStatus = 'trialing' | 'active' | 'past_due' | 'canceled' | 'expired'

/** Statuts lus comme « dégradés » par la bannière (données toujours consultables). */
export const DEGRADED_STATUSES: readonly string[] = ['past_due', 'canceled', 'expired']

export type { PlanRead, SubscriptionEffectivePlan }
