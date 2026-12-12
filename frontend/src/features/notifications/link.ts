/**
 * F18 — Lien de destination d'une notification.
 *
 * Dérivé de `object_type` / `object_id` tels que stockés par le backend
 * (aucune donnée inventée). Un objet sans lien affiche la notification
 * sans lien.
 */

import type { Notification } from './api'

export function notificationHref(notification: Notification): string | null {
  const objectId = notification.object_id
  if (notification.object_type === 'session' && objectId) {
    return `/app/sessions/${objectId}`
  }
  if (notification.object_type === 'grant') {
    // La liste des partages dépend du rôle de l'utilisateur courant : pas de
    // détail de grant dans l'UI, on mène vers la page des partages.
    return '/app/account/sharing'
  }
  if (notification.object_type === 'bodyweight') {
    // Invitation à peser (F22) : mène vers le suivi pondéral personnel.
    return '/app/body-weight'
  }
  return null
}
