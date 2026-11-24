import { api, ApiError, toApiError } from '@/api/client'
import type { components } from '@/api/schema'

type AccessGrant = components['schemas']['AccessGrant']
type PaginatedAccessGrantList = components['schemas']['PaginatedAccessGrantList']
type GranteeType = components['schemas']['GranteeTypeEnum']
type GrantStatus = components['schemas']['AccessGrantStatusEnum']

/** AccessGrant avec `scopes` typés (le backend envoie une liste de chaînes ; le schéma déclare `unknown`). */
export type Grant = Omit<AccessGrant, 'scopes'> & { scopes: string[] }

/** Corps de création d'un partage (`CreateGrantRequest`, documenté dans le schéma généré). */
export type CreateGrantInput = components['schemas']['CreateGrantRequest']

type ApiResult<TData> = { data?: TData; error?: unknown; response: Response }

/** Appelle un endpoint et renvoie les données typées (même convention que `authApi`). */
async function call<TData>(fn: () => Promise<ApiResult<TData>>): Promise<TData> {
  let result: ApiResult<TData>
  try {
    result = await fn()
  } catch {
    throw ApiError.network()
  }
  if (!result.response.ok || result.data === undefined) {
    throw toApiError(result.response.status, result.error)
  }
  return result.data
}

/** Le backend sérialise `scopes` en liste de chaînes (voir `core/scopes.py`) ; le schéma ne le type pas. */
function withScopes(grant: AccessGrant): Grant {
  return { ...grant, scopes: grant.scopes as string[] }
}

/** Liste paginée avec `scopes` typés (une intersection directe laisserait `results` ambiguë). */
export type GrantListPage = Omit<PaginatedAccessGrantList, 'results'> & { results: Grant[] }

/** Filtres de la liste des partages (paramètres réels du backend). */
export interface GrantListFilters {
  /** Statut du partage. */
  status?: GrantStatus
  /** Type de bénéficiaire. */
  grantee_type?: GranteeType
  /** Taille de page (max backend 200). */
  page_size?: number
}

/** Partages accordés + partages adressés à moi (coach ou équipe) : liste paginée. */
export function listGrants(page = 1, filters?: GrantListFilters): Promise<GrantListPage> {
  return call(() =>
    api.GET('/api/v1/access-grants/', { params: { query: { page, ...filters } } }),
  ).then((data) => ({ ...data, results: data.results.map(withScopes) }))
}

/**
 * Crée un partage (propriétaire du profil uniquement, e-mail vérifié).
 * Erreurs stables : `forbidden` (403), `conflict` (409, partage déjà existant),
 * `invalid_scope` / `invalid_grantee` / `invalid_expiry` (400).
 */
export function createGrant(input: CreateGrantInput): Promise<Grant> {
  return call(() => api.POST('/api/v1/access-grants/', { body: input })).then(withScopes)
}

/** Le coach bénéficiaire accepte un partage `pending` (e-mail vérifié). Erreurs stables : `forbidden` (403), `grant_expired` (410), `conflict` (409, déjà traité). */
export function acceptGrant(grantId: string): Promise<Grant> {
  return call(() =>
    api.POST('/api/v1/access-grants/{id}/accept/', { params: { path: { id: grantId } } }),
  ).then(withScopes)
}

/** Le coach bénéficiaire refuse un partage `pending` (e-mail vérifié). Erreurs stables : `forbidden` (403), `not_found` (404), `grant_expired` (410), `conflict` (409, déjà traité). */
export function denyGrant(grantId: string): Promise<Grant> {
  return call(() =>
    api.POST('/api/v1/access-grants/{id}/deny/', { params: { path: { id: grantId } } }),
  ).then(withScopes)
}

/** Le propriétaire révoque un partage (effet immédiat). Erreurs stables : `forbidden` (403), `not_found` (404). */
export function revokeGrant(grantId: string): Promise<Grant> {
  return call(() =>
    api.POST('/api/v1/access-grants/{id}/revoke/', { params: { path: { id: grantId } } }),
  ).then(withScopes)
}

export type { GrantStatus, GranteeType }
