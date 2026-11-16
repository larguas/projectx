import { api, ApiError, toApiError } from '@/api/client'
import type { components } from '@/api/schema'

type AccessGrant = components['schemas']['AccessGrant']
type PaginatedAccessGrantList = components['schemas']['PaginatedAccessGrantList']
type GranteeType = components['schemas']['GranteeTypeEnum']
type GrantStatus = components['schemas']['AccessGrantStatusEnum']

/** AccessGrant avec `scopes` typés (le backend envoie une liste de chaînes ; le schéma déclare `unknown`). */
export type Grant = Omit<AccessGrant, 'scopes'> & { scopes: string[] }

/**
 * Corps de création d'un partage. Le client généré n'expose pas ce sérialiseur
 * (`requestBody?: never` — à corriger côté backend) : la forme est donc définie
 * ici, en phase avec `CreateGrantSerializer` (backend).
 */
export interface CreateGrantInput {
  /** ID du profil sportif concerné (propre profil). */
  athlete: string
  grantee_type: GranteeType
  /** ID du profil coach (annuaire) ou de l'équipe. */
  grantee_id: string
  /** Au moins un scope ; voir `ACCESS_SCOPES`. */
  scopes: string[]
  /** Date d'expiration optionnelle (ISO date-time) ; null = sans expiration. */
  expires_at?: string | null
}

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

/** Partages accordés + partages adressés à moi (coach) : liste paginée. */
export function listGrants(page = 1): Promise<GrantListPage> {
  return call(() => api.GET('/api/v1/access-grants/', { params: { query: { page } } })).then(
    (data) => ({ ...data, results: data.results.map(withScopes) }),
  )
}

/**
 * Crée un partage (propriétaire du profil uniquement, e-mail vérifié).
 * Erreurs stables : `forbidden` (403), `conflict` (409, partage déjà existant),
 * `invalid_scope` / `invalid_grantee` / `invalid_expiry` (400).
 */
export function createGrant(input: CreateGrantInput): Promise<Grant> {
  return call(() =>
    // Le client généré déclare `requestBody?: never` pour cette opération
    // (à corriger côté backend) : on caste pour transmettre le corps typé.
    api.POST('/api/v1/access-grants/', { body: input as never }),
  ).then(withScopes)
}

/** Le coach bénéficiaire accepte un partage `pending` (e-mail vérifié). Erreurs stables : `forbidden` (403), `grant_expired` (410). */
export function acceptGrant(grantId: string): Promise<Grant> {
  return call(() =>
    api.POST('/api/v1/access-grants/{id}/accept/', { params: { path: { id: grantId } } }),
  ).then(withScopes)
}

/** Le propriétaire révoque un partage (effet immédiat). Erreurs stables : `forbidden` (403), `not_found` (404). */
export function revokeGrant(grantId: string): Promise<Grant> {
  return call(() =>
    api.POST('/api/v1/access-grants/{id}/revoke/', { params: { path: { id: grantId } } }),
  ).then(withScopes)
}

export type { GrantStatus, GranteeType }
