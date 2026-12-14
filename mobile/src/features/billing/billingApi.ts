/**
 * Abonnement (module « Compte ») — client API facturation.
 *
 * Aucun donnée de paiement ne transite par l'app : le checkout redirige vers
 * la page hébergée du prestataire (`checkout_url`). 503 =
 * `billing_not_configured` (prestataire absent) : message honnête, sans faux
 * lien.
 */

import * as WebBrowser from 'expo-web-browser';

import { api, toApiError } from '@/api/client';
import type { components } from '@/api/schema';

type Schemas = components['schemas'];

/** Offre du vitrine (`GET /plans/`). */
export type PlanRead = Schemas['PlanRead'];
/** Droits effectifs de l'utilisateur connecté (`GET /subscriptions/me/`). */
export type SubscriptionMe = Schemas['SubscriptionMe'];
/** Période de facturation. */
export type BillingPeriod = Schemas['BillingPeriodEnum'];

/** Liste publique des offres. */
export async function listPlans(): Promise<PlanRead[]> {
  const { data, error, response } = await api.GET('/api/v1/plans/');
  if (error || !data) throw toApiError(response.status, error);
  return data as PlanRead[];
}

/** Droits effectifs de l'utilisateur connecté. */
export async function getSubscriptionMe(): Promise<SubscriptionMe> {
  const { data, error, response } = await api.GET('/api/v1/subscriptions/me/');
  if (error || !data) throw toApiError(response.status, error);
  return data as SubscriptionMe;
}

/**
 * Dépôt vers la page hébergée du prestataire puis ouverture dans le
 * navigateur système. Renvoie `false` si le prestataire n'est pas configuré
 * (503 `billing_not_configured`).
 */
export async function startCheckout(planSlug: string, billingPeriod: BillingPeriod): Promise<boolean> {
  const { data, error, response } = await api.POST('/api/v1/subscriptions/checkout/', {
    body: { plan: planSlug, billing_period: billingPeriod },
  });
  if (error || !data) {
    if (response.status === 503) return false;
    throw toApiError(response.status, error);
  }
  const url = (data as Schemas['CheckoutResponse']).checkout_url;
  await WebBrowser.openBrowserAsync(url);
  return true;
}

/** Annulation de l'abonnement (idempotente côté serveur). */
export async function cancelSubscription(): Promise<SubscriptionMe> {
  const { data, error, response } = await api.POST('/api/v1/subscriptions/cancel/');
  if (error || !data) throw toApiError(response.status, error);
  return data as SubscriptionMe;
}

/** Reprise d'un abonnement (idempotente côté serveur). */
export async function resumeSubscription(): Promise<SubscriptionMe> {
  const { data, error, response } = await api.POST('/api/v1/subscriptions/resume/');
  if (error || !data) throw toApiError(response.status, error);
  return data as SubscriptionMe;
}

/**
 * Formatage d'un prix en centimes vers un libellé monétaire (ex. « 9,90 € »).
 * Les montants entiers sont affichés sans décimales.
 */
export function formatCents(cents: number, currency: string, locale?: string): string {
  const isWhole = cents % 100 === 0;
  return new Intl.NumberFormat(locale || 'fr-FR', {
    style: 'currency',
    currency,
    minimumFractionDigits: isWhole ? 0 : 2,
    maximumFractionDigits: 2,
  }).format(cents / 100);
}

/**
 * Extrait un champ localisé d'un plan (`name`/`tagline` : {fr, en} ou chaîne),
 * validé caractère par caractère. La langue demandée est prioritaire, puis le
 * français, puis toute autre chaîne disponible.
 */
export function localizedField(value: unknown, lang: string): string {
  if (typeof value === 'string') return value;
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return '';
  const record = value as Record<string, unknown>;
  for (const key of [lang, 'fr', 'en']) {
    const item = record[key];
    if (typeof item === 'string' && item.length > 0) return item;
  }
  return '';
}

/**
 * Extrait les features d'un plan, validé caractère par caractère (même règle
 * que `localizedField`, sur une liste de chaînes).
 */
export function planFeatures(value: unknown, lang: string): string[] {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return [];
  const record = value as Record<string, unknown>;
  for (const key of [lang, 'fr', 'en']) {
    const list = record[key];
    if (Array.isArray(list)) {
      const strings = list.filter((item): item is string => typeof item === 'string');
      if (strings.length > 0) return strings;
    }
  }
  return [];
}