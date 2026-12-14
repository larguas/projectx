import { ApiError } from '@/api/client';

/**
 * Mapping des erreurs API (format unique du backend) vers des clés i18n.
 * Le backend renvoie toujours `{ error: { code, message, details } }` ; on
 * traduit le `code` en message localisé, avec repli sur un message générique.
 */

/** Clés i18n disponibles sous `errors.*` (voir les locales fr/en). */
export type ErrorKey =
  | 'generic'
  | 'network'
  | 'timeout'
  | 'unauthorized'
  | 'forbidden'
  | 'notFound'
  | 'conflict'
  | 'validation'
  | 'rateLimited'
  | 'upgradeRequired'
  | 'clientRevoked'
  | 'billingNotConfigured'
  | 'featureDisabled'
  | 'tryAgain';

/** Codes du backend → clé i18n. */
const CODE_MAP: Record<string, ErrorKey> = {
  network_error: 'network',
  timeout: 'timeout',
  authentication_required: 'unauthorized',
  token_not_valid: 'unauthorized',
  token_not_found: 'unauthorized',
  user_not_active: 'unauthorized',
  permission_denied: 'forbidden',
  not_found: 'notFound',
  conflict: 'conflict',
  validation_error: 'validation',
  invalid: 'validation',
  rate_limited: 'rateLimited',
  throttle: 'rateLimited',
  protocol_upgrade_required: 'upgradeRequired',
  client_revoked: 'clientRevoked',
  billing_not_configured: 'billingNotConfigured',
  feature_disabled: 'featureDisabled',
};

/** Retourne la clé i18n correspondant à une erreur (ou `generic`). */
export function errorKeyFromApiError(error: unknown): ErrorKey {
  if (error instanceof ApiError) {
    if (error.status === 0) return 'network';
    if (error.status === 408) return 'timeout';
    if (error.status === 401) return 'unauthorized';
    if (error.status === 403) return 'forbidden';
    if (error.status === 404) return 'notFound';
    if (error.status === 409) return 'conflict';
    if (error.status === 422 || error.status === 400) return 'validation';
    if (error.status === 426) return 'upgradeRequired';
    if (error.status === 429) return 'rateLimited';
    if (error.status >= 500) return 'generic';
    return CODE_MAP[error.code] ?? 'generic';
  }
  return 'generic';
}

/** Vrai si l'erreur est une panne réseau transitoire (retry possible). */
export function isNetworkError(error: unknown): boolean {
  return error instanceof ApiError && error.status === 0;
}