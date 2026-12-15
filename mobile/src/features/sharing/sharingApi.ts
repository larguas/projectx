/**
 * Partage de données (F07) — client API des autorisations d'accès.
 *
 * Un partage (`AccessGrant`) accorde à un coach ou une équipe un lot de
 * scopes sur les données d'un sportif. Le backend inclut dans la liste à la
 * fois les partages que J'AI accordés et ceux qui me sont adressés : le
 * filtrage (granted_by vs grantee) se fait côté écran, comme sur le frontend.
 */

import { api, toApiError } from '@/api/client';
import type { components } from '@/api/schema';

type Schemas = components['schemas'];

/** Une autorisation d'accès (`GET /access-grants/`). */
export type Grant = Schemas['AccessGrant'];
/** Corps de création d'un partage (`POST /access-grants/`). */
export type CreateGrantInput = Schemas['CreateGrantRequest'];

/**
 * Liste des partages (tous, paginée). Les filtres athlete/statut restent
 * possibles côté écran : on récupère la première page (50) comme le frontend.
 */
export async function listGrants(): Promise<Grant[]> {
  const { data, error, response } = await api.GET('/api/v1/access-grants/', {
    params: { query: { page_size: 50 } },
  });
  if (error || !data) throw toApiError(response.status, error);
  return (data as Schemas['PaginatedAccessGrantList']).results;
}

/** Crée un partage (201). Erreurs stables : `invalid_grantee`, 403 si non vérifié. */
export async function createGrant(input: CreateGrantInput): Promise<Grant> {
  const { data, error, response } = await api.POST('/api/v1/access-grants/', { body: input });
  if (error || !data) throw toApiError(response.status, error);
  return data as Grant;
}

/** Accepte une invitation reçue. */
export async function acceptGrant(id: string): Promise<void> {
  const { error, response } = await api.POST('/api/v1/access-grants/{id}/accept/', {
    params: { path: { id } },
  });
  if (error) throw toApiError(response.status, error);
}

/** Refuse une invitation reçue. */
export async function denyGrant(id: string): Promise<void> {
  const { error, response } = await api.POST('/api/v1/access-grants/{id}/deny/', {
    params: { path: { id } },
  });
  if (error) throw toApiError(response.status, error);
}

/** Révoque un partage que j'ai accordé. */
export async function revokeGrant(id: string): Promise<void> {
  const { error, response } = await api.POST('/api/v1/access-grants/{id}/revoke/', {
    params: { path: { id } },
  });
  if (error) throw toApiError(response.status, error);
}

/**
 * Scopes de la plateforme (miroir de `backend/core/scopes.py`) : le backend
 * est l'autorité, l'app ne fait qu'afficher ces scopes en langage clair. Un
 * scope inconnu est affiché tel quel plutôt que masqué.
 */
export const ACCESS_SCOPES = [
  'sessions:read',
  'sessions:write',
  'analytics:read',
  'reports:read',
  'devices:read',
  'setups:read',
  'setups:write',
] as const;

/** Clé i18n du libellé d'un scope, ou `null` si le scope est inconnu. */
export function scopeLabelKey(scope: string): string | null {
  const keys: Record<string, string> = {
    'sessions:read': 'settings.account.sharing.scopes.sessionsRead',
    'sessions:write': 'settings.account.sharing.scopes.sessionsWrite',
    'analytics:read': 'settings.account.sharing.scopes.analyticsRead',
    'reports:read': 'settings.account.sharing.scopes.reportsRead',
    'devices:read': 'settings.account.sharing.scopes.devicesRead',
    'setups:read': 'settings.account.sharing.scopes.setupsRead',
    'setups:write': 'settings.account.sharing.scopes.setupsWrite',
  };
  return keys[scope] ?? null;
}

/** Le lot de scopes inclut-il un accès en écriture ? (badge du sélecteur F07.) */
export function hasWriteAccess(scopes: readonly string[]): boolean {
  return scopes.some((scope) => scope.endsWith(':write'));
}

/**
 * Garde runtime pour `AccessGrant.scopes` : le schéma OpenAPI le déclare
 * `unknown` alors que le backend renvoie une liste de chaînes de scopes.
 * Exception « interface étroite + guard » autorisée par AGENTS.md.
 */
export function asScopes(value: unknown): string[] {
  return Array.isArray(value)
    ? value.filter((scope): scope is string => typeof scope === 'string')
    : [];
}