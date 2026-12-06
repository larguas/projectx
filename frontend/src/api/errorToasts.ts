import { toast } from 'sonner'
import i18n from '@/i18n'

import { ApiError } from './client'

/**
 * Payload d'erreur parsé depuis le corps d'une réponse d'erreur.
 * `code` est stable (machine-readable) ; `details.detail` porte le motif précis
 * (ex. le scope manquant, le motif de refus) ; le message de haut niveau est le
 * défaut ou le spécifié par le service.
 */
export interface ErrorPayload {
  code?: string
  message?: string
  details?: unknown
}

/**
 * Toast d'erreur réseau global (F05) : affiché uniquement en cas d'échec de
 * connexion (statut 0). Le message ne contient jamais d'URL ni de jeton.
 */
export function reportNetworkError(error: unknown): void {
  if (!(error instanceof ApiError) || error.status !== 0) return
  toast.error(i18n.t('errors.networkToast'))
}

/** Anti-spam : un seul toast « accès refusé » par fenêtre de temps. */
const PERMISSION_TOAST_COOLDOWN_MS = 5_000
let lastPermissionToastAt = 0

/**
 * Lit le corps d'une réponse d'erreur (`ErrorResponse`) depuis le middleware —
 * clone avant lecture, aucun flux ne traverse les réponses visitées.
 * Retourne `null` si le corps ne peut pas être parsé.
 */
export async function readErrorPayload(response: Response): Promise<ErrorPayload | null> {
  try {
    const data = await response.clone().json()
    const error = data?.error
    if (!error || typeof error !== 'object') return null
    return error as ErrorPayload
  } catch {
    return null
  }
}

/**
 * Extrait le motif précis d'un `403` : `details.detail` (motif exact côté
 * serveur, ex. « Droit requis : sessions:read » ou « Vérifiez votre e-mail »),
 * à défaut le message de haut niveau pour les erreurs de service (message
 * spécifique), puis repli localisé. Jamais le défaut générique.
 */
function permissionReason(payload: ErrorPayload | null): string | null {
  if (!payload) return null
  const details = payload.details
  if (details && typeof details === 'object' && !Array.isArray(details)) {
    const detail = (details as Record<string, unknown>).detail
    if (typeof detail === 'string' && detail.trim()) return detail.trim()
  }
  if (
    payload.code !== 'permission_denied' &&
    typeof payload.message === 'string' &&
    payload.message.trim()
  ) {
    return payload.message.trim()
  }
  return null
}

/**
 * Explique un `403` à l'utilisateur (F05) : le backend reste l'autorité sur
 * les droits, l'interface se contente de rendre l'échec compréhensible — le
 * motif exact est repris du corps de la réponse (jamais un message générique
 * censé couvrir toutes les situations).
 */
export function reportPermissionDenied(payload?: ErrorPayload | null): void {
  const now = Date.now()
  if (now - lastPermissionToastAt < PERMISSION_TOAST_COOLDOWN_MS) return
  lastPermissionToastAt = now
  toast.error(i18n.t('errors.permissionDeniedTitle'), {
    description: permissionReason(payload ?? null) ?? i18n.t('errors.permissionDeniedMessage'),
  })
}
