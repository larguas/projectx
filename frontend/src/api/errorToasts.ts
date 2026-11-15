import { toast } from 'sonner'
import i18n from '@/i18n'

import { ApiError } from './client'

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
 * Explique un `403` à l'utilisateur (F05) : le backend reste l'autorité sur
 * les droits, l'interface se contente de rendre l'échec compréhensible.
 */
export function reportPermissionDenied(): void {
  const now = Date.now()
  if (now - lastPermissionToastAt < PERMISSION_TOAST_COOLDOWN_MS) return
  lastPermissionToastAt = now
  toast.error(i18n.t('errors.permissionDeniedTitle'), {
    description: i18n.t('errors.permissionDeniedMessage'),
  })
}
