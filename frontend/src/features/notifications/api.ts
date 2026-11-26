/**
 * API du centre de notifications (feature 10 backend).
 *
 * Les notifications sont strictement isolées par l'utilisateur courant — le
 * backend ne renvoie jamais celles d'un autre utilisateur ; les appels
 * échouent en `ApiError` (jamais en état local).
 */

import { api, ApiError, toApiError } from '@/api/client'
import type { components } from '@/api/schema'

type Schemas = components['schemas']

/** Notification (lecture seule — la création passe par les services backend). */
export type Notification = Schemas['Notification']
/** Liste paginée de notifications. */
export type PaginatedNotifications = Schemas['PaginatedNotificationList']
/** Compteur de notifications non lues. */
export type UnreadCount = Schemas['UnreadCount']
/** Réponse de `POST /mark-all-read/`. */
export type MarkAllRead = Schemas['MarkAllRead']

type ApiResult<TData> = { data?: TData; error?: unknown; response: Response }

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

/** Liste paginée des notifications de l'utilisateur courant. */
export function listNotifications(page = 1): Promise<PaginatedNotifications> {
  return call(() => api.GET('/api/v1/notifications/', { params: { query: { page } } }))
}

/** Compteur de notifications non lues. */
export function getUnreadCount(): Promise<UnreadCount> {
  return call(() => api.GET('/api/v1/notifications/unread-count/'))
}

/** Marque une notification comme lue (idempotente). */
export function markNotificationRead(id: string): Promise<Notification> {
  return call(() => api.POST('/api/v1/notifications/{id}/read/', { params: { path: { id } } }))
}

/** Marque toutes les notifications non lues comme lues. */
export function markAllNotificationsRead(): Promise<MarkAllRead> {
  return call(() => api.POST('/api/v1/notifications/mark-all-read/'))
}
