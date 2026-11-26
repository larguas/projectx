/**
 * Hooks TanStack Query du centre de notifications (feature 10 backend).
 *
 * Le compteur non lu alimente la cloche du bandeau supérieur ; la liste et le
 * marquage (simple / tout marquer) vivent sur la page `/app/notifications`.
 * Les deux sont invalides par les événements temps réel (`invalidateForEvent`)
 * et par les mutations locales.
 */

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'

import { queryKeys } from '@/api/queryKeys'
import { postInvalidation } from '@/features/realtime/crossTab'

import {
  getUnreadCount,
  listNotifications,
  markAllNotificationsRead,
  markNotificationRead,
} from './api'

/** Liste paginée des notifications (page 1 par défaut). */
export function useNotificationsList(page = 1) {
  return useQuery({
    queryKey: queryKeys.notifications.list(page),
    queryFn: () => listNotifications(page),
  })
}

/** Compteur de notifications non lues (cloche du bandeau supérieur). */
export function useUnreadCount() {
  return useQuery({
    queryKey: queryKeys.notifications.unreadCount(),
    queryFn: () => getUnreadCount(),
    // Repli par interrogation rapide tant que le compteur bouge ? La valeur se
    // rafraîchit par invalidation (événement temps réel) ; le polling n'est pas
    // nécessaire. 5 s de staleTime pour éviter les rafales.
    staleTime: 5000,
  })
}

/** Marque une notification comme lue (idempotente). */
export function useMarkNotificationRead() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (id: string) => markNotificationRead(id),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.notifications.all })
      // Les autres onglets reçoivent le même rafraîchissement (voir crossTab).
      postInvalidation([queryKeys.notifications.all])
    },
  })
}

/** Marque toutes les notifications comme lues. */
export function useMarkAllNotificationsRead() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: () => markAllNotificationsRead(),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.notifications.all })
      // Les autres onglets reçoivent le même rafraîchissement (voir crossTab).
      postInvalidation([queryKeys.notifications.all])
    },
  })
}
