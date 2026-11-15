import type { Middleware } from 'openapi-fetch'

import { reportPermissionDenied } from './errorToasts'

/**
 * Signalisation globale des erreurs d'API (F05) : un `403` final est expliqué
 * par un toast. Les autres statuts sont gérés au point d'appel (formulaires,
 * requêtes TanStack Query) ; les erreurs réseau sont signalées là où l'échec
 * est systémique (rafraîchissement de session).
 */
export const errorReportingMiddleware: Middleware = {
  async onResponse({ response }) {
    if (response.status === 403) reportPermissionDenied()
  },
}
