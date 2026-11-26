import { useSearchParams } from 'react-router'
import { useTranslation } from 'react-i18next'
import { Bell, Wifi, WifiOff } from 'lucide-react'

import { cn } from '@/lib/utils'
import { EmptyState } from '@/components/EmptyState'
import { ErrorState } from '@/components/ErrorState'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { Skeleton } from '@/components/ui/skeleton'

import {
  useNotificationsList,
  useUnreadCount,
  useMarkNotificationRead,
  useMarkAllNotificationsRead,
} from './hooks'
import { NotificationRow } from './NotificationRow'
import { useRealtimeStatus } from '@/features/realtime/RealtimeProvider'

/**
 * Centre de notifications (F18) : liste paginée, marquage simple et global,
 * libellé d'état du temps réel. La liste suit l'URL (`?page=N`) comme les
 * autres listes de la console.
 */
export function NotificationsPanel() {
  const { t, i18n } = useTranslation()
  const locale = i18n.resolvedLanguage ?? 'fr'

  const [searchParams, setSearchParams] = useSearchParams()
  const page = Math.max(1, Number(searchParams.get('page') ?? '1') || 1)
  const setPage = (value: number) => {
    const params = new URLSearchParams(searchParams)
    if (value <= 1) params.delete('page')
    else params.set('page', String(value))
    setSearchParams(params)
  }

  const query = useNotificationsList(page)
  const unread = useUnreadCount()
  const markRead = useMarkNotificationRead()
  const markAll = useMarkAllNotificationsRead()
  const { status, fallbackActive } = useRealtimeStatus()

  const data = query.data
  const items = data?.results ?? []
  const unreadCount = unread.data?.count ?? 0

  const realtimeStatus = fallbackActive ? 'unavailable' : status

  const handleMarkRead = (id: string) => {
    markRead.mutate(id)
  }

  return (
    <Card>
      <CardContent className="space-y-4 pt-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <span
            className={cn(
              'inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs',
              realtimeStatus === 'connected'
                ? 'border-success/30 text-success'
                : realtimeStatus === 'unavailable'
                  ? 'border-warning/30 text-warning'
                  : 'border-border/60 text-muted-foreground',
            )}
            role="status"
            aria-live="polite"
          >
            {realtimeStatus === 'connected' ? (
              <Wifi aria-hidden className="size-3.5" />
            ) : (
              <WifiOff aria-hidden className="size-3.5" />
            )}
            {t(
              `notifications.connection.${realtimeStatus === 'closed' ? 'closed' : realtimeStatus}`,
            )}
          </span>
          {unreadCount > 0 ? (
            <Button
              variant="secondary"
              size="sm"
              disabled={markAll.isPending}
              onClick={() => markAll.mutate()}
            >
              {t('notifications.markAllRead')} ({unreadCount})
            </Button>
          ) : null}
        </div>

        {query.isError ? (
          <ErrorState
            title={t('notifications.loadErrorTitle')}
            message={t('notifications.loadErrorMessage')}
            onRetry={() => void query.refetch()}
          />
        ) : query.isPending ? (
          <div className="space-y-3" aria-busy data-testid="notifications-loading">
            {[0, 1, 2].map((row) => (
              <div key={row} className="flex items-center gap-3 px-2">
                <Skeleton className="size-9 rounded-full" />
                <div className="flex-1 space-y-2">
                  <Skeleton className="h-4 w-2/3" />
                  <Skeleton className="h-3 w-1/2" />
                </div>
              </div>
            ))}
          </div>
        ) : items.length === 0 ? (
          <EmptyState
            icon={Bell}
            title={t('notifications.emptyTitle')}
            message={t('notifications.emptyMessage')}
          />
        ) : (
          <ul className="flex flex-col divide-y divide-border/60">
            {items.map((notification) => (
              <NotificationRow
                key={notification.id}
                notification={notification}
                locale={locale}
                showMarkRead
                onMarkRead={handleMarkRead}
              />
            ))}
          </ul>
        )}

        {data && (data.next || data.previous) ? (
          <div className="flex items-center justify-between">
            <Button
              variant="ghost"
              size="sm"
              disabled={!data.previous}
              onClick={() => setPage(page - 1)}
            >
              {t('dataTable.previous')}
            </Button>
            <span className="text-sm text-muted-foreground" aria-live="polite">
              {t('sessions.pageInfo', { page })}
            </span>
            <Button
              variant="ghost"
              size="sm"
              disabled={!data.next}
              onClick={() => setPage(page + 1)}
            >
              {t('dataTable.next')}
            </Button>
          </div>
        ) : null}
      </CardContent>
    </Card>
  )
}
