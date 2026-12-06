import type { Middleware } from 'openapi-fetch'

import { readErrorPayload, reportPermissionDenied } from './errorToasts'

/**
 * Codes de `403` déjà représentés par l'interface elle-même : la garde coach
 * (`subscription_required`) et les actions applicatives (`forbidden`, toast
 * dédié côté composant) — un toast global double ce traitement.
 */
const HANDLED_403_CODES = new Set(['subscription_required', 'forbidden'])

/**
 * Signalisation globale des erreurs d'API (F05) : un `403` non géré renvoie un
 * toast explicite (motif serveur repris du corps de la réponse, jamais un
 * message générique). Les autres statuts sont gérés au point d'appel ; les
 * erreurs réseau sont signalées là où l'échec est systémique.
 */
export const errorReportingMiddleware: Middleware = {
  async onResponse({ response }) {
    if (response.status !== 403) return
    const payload = await readErrorPayload(response)
    if (payload?.code && HANDLED_403_CODES.has(payload.code)) return
    reportPermissionDenied(payload)
  },
}
