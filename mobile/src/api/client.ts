import createClient, { type Client, type Middleware } from 'openapi-fetch';

import { ensureFreshAccessToken, forceSignOut } from '@/auth/refresh';
import { useSessionStore } from '@/auth/sessionStore';
import { env } from '@/lib/env';

import type { components, paths } from './schema';

/**
 * Client d'API généré (openapi-fetch typé sur `schema.d.ts`, généré depuis
 * `backend/openapi.yaml` — même approche que le frontend, régénéré par
 * `make api-client`).
 *
 * Le middleware d'authentification (`authMiddleware`) reproduit celui du
 * frontend : jeton frais en `onRequest`, refresh unique + relance sur 401
 * en `onResponse`. Les endpoints réellement publics sont exclus.
 */

export type ApiPaths = paths;

type ErrorPayload = components['schemas']['ErrorPayload'];
type ErrorResponse = components['schemas']['ErrorResponse'];

/** Erreur d'API : enveloppe le format d'erreur unique du backend. */
export class ApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly details: unknown;

  constructor(status: number, payload?: Partial<ErrorPayload> | null) {
    super(payload?.message ?? `HTTP ${status}`);
    this.name = 'ApiError';
    this.status = status;
    this.code = payload?.code ?? 'unknown_error';
    this.details = payload?.details ?? null;
  }

  /** Échec réseau (aucune réponse HTTP reçue) : statut 0. */
  static network(): ApiError {
    return new ApiError(0, { code: 'network_error', message: 'network_error' });
  }
}

/** Convertit le corps d'une réponse d'erreur (`ErrorResponse`) en `ApiError`. */
export function toApiError(status: number, body?: ErrorResponse | unknown): ApiError {
  const payload = (body as ErrorResponse | undefined)?.error;
  return new ApiError(status, payload);
}

/**
 * Extrait la donnée d'une réponse ou lève une `ApiError` sur échec.
 * À utiliser dans les `queryFn` TanStack Query.
 */
export function unwrap<TData>(result: {
  data?: TData;
  error?: unknown;
  response: Response;
}): TData | undefined {
  if (result.error !== undefined) throw toApiError(result.response.status, result.error);
  return result.data;
}

/** Intercepteur d'authentification (miroir de `frontend/src/api/authMiddleware.ts`). */
export const authMiddleware: Middleware = {
  async onRequest({ request }) {
    if (isPublicAuthPath(request.url)) return;
    const token = await ensureFreshAccessToken();
    if (token) request.headers.set('Authorization', `Bearer ${token}`);
  },

  async onResponse({ request, response }) {
    if (response.status !== 401 || isPublicAuthPath(request.url)) return;
    // Jeton expiré en cours de route : refresh unique puis relance une fois.
    const token = await ensureFreshAccessToken();
    // Contrat openapi-fetch (>= 0.17) : `onResponse` ne renvoie QUELQUE CHOSE
    // que pour REMPLACER la réponse, et alors uniquement un `new Response()`
    // — en React Native l'objet Response de fetch natif n'est pas
    // `instanceof Response` global, d'où l'exception « must return new
    // Response() » si on renvoie la réponse d'origine. Sans modification :
    // `return;` (undefined).
    if (!token) return; // Déconnexion propre déjà déclenchée.
    const retry = request.clone();
    retry.headers.set('Authorization', `Bearer ${token}`);
    try {
      const retried = await fetch(retry);
      // Reconstruction d'une Response conforme (headers recopiés dans un
      // enregistrement plat, plus portable que l'instance Headers de RN).
      const headers: Record<string, string> = {};
      retried.headers.forEach((value, key) => {
        headers[key] = value;
      });
      return new Response(await retried.text(), {
        status: retried.status,
        statusText: retried.statusText,
        headers,
      });
    } catch {
      // Échec réseau sur la relance : on ne modifie pas la réponse (le 401
      // d'origine est conservé) ; TanStack Query réessaiera plus tard.
      return;
    }
  },
};

/**
 * Chemins publics de l'authentification (d'après le backend, `AllowAny`).
 * Attention : certains chemins sous `/auth/*` sont authentifiés
 * (`device/approve`, `clients`, `password/change`, `logout`) — une exclusion
 * par préfixe les priverait du jeton.
 */
const PUBLIC_AUTH_PATHS: readonly string[] = [
  '/api/v1/plans/',
  '/api/v1/auth/login/',
  '/api/v1/auth/register/',
  '/api/v1/auth/refresh/',
  '/api/v1/auth/password/forgot/',
  '/api/v1/auth/password/reset/',
  '/api/v1/auth/email/verify/',
  '/api/v1/auth/email/resend/',
  '/api/v1/auth/device/code/',
  '/api/v1/auth/device/token/',
];

function isPublicAuthPath(url: string): boolean {
  try {
    const pathname = new URL(url, env.apiBaseUrl).pathname;
    return PUBLIC_AUTH_PATHS.includes(pathname);
  } catch {
    return false;
  }
}

/** Crée un client openapi-fetch typé sur le schéma généré. */
export function createApiClient(baseUrl = env.apiBaseUrl): Client<paths> {
  const client = createClient<paths>({ baseUrl });
  client.use(authMiddleware);
  return client;
}

/** Client par défaut de l'application. */
export const api = createApiClient();

/**
 * Déconnexion : blacklist best-effort du refresh côté serveur puis purge
 * locale (trousseau + store). Toujours réussie côté client.
 */
export async function logout(): Promise<void> {
  const { loadRefreshToken } = await import('@/auth/tokenStorage');
  const token = await loadRefreshToken();
  if (token) {
    try {
      await fetch(`${env.apiBaseUrl}/api/v1/auth/logout/`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ refresh: token }),
      });
    } catch {
      // Best-effort : la déconnexion locale a lieu dans tous les cas.
    }
  }
  await forceSignOut();
  useSessionStore.getState().signOut();
}