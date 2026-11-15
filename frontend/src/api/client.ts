import createClient, { type Client, type Middleware } from 'openapi-fetch'
import { env } from '@/lib/env'
import type { components, paths } from './schema'

export type ApiPaths = paths

type ErrorPayload = components['schemas']['ErrorPayload']
type ErrorResponse = components['schemas']['ErrorResponse']

/**
 * Erreur d'API : enveloppe le format d'erreur unique du backend (`ErrorResponse`).
 * `code` est stable et machine-readable ; `details` porte ex. les erreurs par champ.
 */
export class ApiError extends Error {
  readonly status: number
  readonly code: string
  readonly details: unknown

  constructor(status: number, payload?: Partial<ErrorPayload> | null) {
    super(payload?.message ?? `HTTP ${status}`)
    this.name = 'ApiError'
    this.status = status
    this.code = payload?.code ?? 'unknown_error'
    this.details = payload?.details ?? null
  }

  /** Échec réseau (aucune réponse HTTP reçue) : statut 0, sans URL ni jeton. */
  static network(): ApiError {
    return new ApiError(0, { code: 'network_error', message: 'network_error' })
  }
}

/** Convertit le corps d'une réponse d'erreur (`ErrorResponse`) en `ApiError`. */
export function toApiError(status: number, body?: ErrorResponse | unknown): ApiError {
  const payload = (body as ErrorResponse | undefined)?.error
  return new ApiError(status, payload)
}

/**
 * Extrait la donnée d'une réponse ou lève une `ApiError` sur échec.
 * À utiliser dans les `queryFn` TanStack Query pour bénéficier des réessais configurés.
 */
export function unwrap<TData>(result: {
  data?: TData
  error?: unknown
  response: Response
}): TData | undefined {
  if (result.error !== undefined) throw toApiError(result.response.status, result.error)
  return result.data
}

/**
 * Point d'extension : les intercepteurs (ex. jeton d'authentification en F05)
 * s'enregistrent ici avant la création du client.
 */
const middlewares: Middleware[] = []

/** Enregistre un intercepteur sur le client par défaut (et tout futur client). */
export function registerMiddleware(middleware: Middleware): void {
  middlewares.push(middleware)
  api.use(middleware)
}

export function resolveBaseUrl(mount: string): string {
  // Les chemins du schéma OpenAPI incluent déjà le préfixe de montage `/api`
  // (ex. `GET /api/v1/health/`) ; la base du client doit être l'origine,
  // sinon on obtiendrait des URLs doubles (`/api/api/...`).
  return mount.replace(/^\/api\/?$/, '')
}

/** Crée un client openapi-fetch typé sur le schéma généré. */
export function createApiClient(baseUrl = resolveBaseUrl(env.apiBaseUrl)): Client<paths> {
  const client = createClient<paths>({ baseUrl })
  for (const middleware of middlewares) client.use(middleware)
  return client
}

/** Client par défaut de l'application (base relative à l'origine). */
export const api = createApiClient()
