/**
 * Scopes de la plateforme (F07).
 *
 * Liste miroir de `backend/core/scopes.py` (décision d'architecture n°8) :
 * le backend est l'autorité, le frontend ne fait qu'afficher ces scopes en
 * langage clair. Un scope inconnu (retourné par le backend) est affiché tel
 * quel plutôt que masqué.
 */

export const ACCESS_SCOPES = [
  'sessions:read',
  'sessions:write',
  'analytics:read',
  'reports:read',
  'devices:read',
  'setups:read',
  'setups:write',
] as const

export type AccessScope = (typeof ACCESS_SCOPES)[number]

const SCOPE_LABEL_KEYS: Record<AccessScope, string> = {
  'sessions:read': 'grants.scopes.sessionsRead',
  'sessions:write': 'grants.scopes.sessionsWrite',
  'analytics:read': 'grants.scopes.analyticsRead',
  'reports:read': 'grants.scopes.reportsRead',
  'devices:read': 'grants.scopes.devicesRead',
  'setups:read': 'grants.scopes.setupsRead',
  'setups:write': 'grants.scopes.setupsWrite',
}

/** Clé i18n du libellé d'un scope, ou `null` si le scope est inconnu. */
export function scopeLabelKey(scope: string): string | null {
  return (SCOPE_LABEL_KEYS as Record<string, string>)[scope] ?? null
}

/** Le lot de scopes inclut-il un accès en écriture ? (badge du sélecteur.) */
export function hasWriteAccess(scopes: readonly string[]): boolean {
  return scopes.some((scope) => scope.endsWith(':write'))
}
