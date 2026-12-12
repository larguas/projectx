import { Bell } from 'lucide-react'
import { useNavigate } from 'react-router'
import { useTranslation } from 'react-i18next'

import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { Skeleton } from '@/components/ui/skeleton'

import { useUnreadCount, useNotificationsList } from './hooks'
import { NotificationRow } from './NotificationRow'

/**
 * Cloche de notifications (F18) : compteur de non lus + panneau déroulant
 * (5 dernières notifications) + lien vers la page dédiée.
 */
export function NotificationsBell() {
  const { t, i18n } = useTranslation()
  const locale = i18n.resolvedLanguage ?? 'fr'
  const navigate = useNavigate()

  const unread = useUnreadCount()
  const list = useNotificationsList(1)

  const count = unread.data?.count ?? 0
  const items = list.data?.results?.slice(0, 5) ?? []

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          variant="ghost"
          size="icon"
          className="relative"
          // Le badge est tronqué à « 99+ » : le nom accessible doit contenir le
          // texte visible (axe label-content-name-mismatch) — au-delà de 99, on
          // réutilise donc l'affichage tronqué plutôt que le compte brut.
          aria-label={
            count > 99
              ? t('notifications.title') + ' — 99+'
              : count > 0
                ? t('notifications.title') + ' — ' + t('notifications.unreadCount', { count })
                : t('notifications.title')
          }
          title={t('notifications.title')}
        >
          <Bell aria-hidden />
          {count > 0 ? (
            <Badge
              variant="primary"
              className="absolute -right-1 -top-1 flex h-4 min-w-4 items-center justify-center rounded-full px-1 text-[10px] leading-none"
            >
              {count > 99 ? '99+' : count}
            </Badge>
          ) : null}
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-80 p-2">
        <DropdownMenuLabel className="flex items-center justify-between px-1 py-1.5">
          <span className="text-sm font-semibold">{t('notifications.title')}</span>
          {count > 0 ? (
            <Badge variant="secondary" className="text-[10px]">
              {t('notifications.unreadCount', { count })}
            </Badge>
          ) : null}
        </DropdownMenuLabel>
        <DropdownMenuSeparator />
        <div className="max-h-80 overflow-y-auto">
          {list.isPending ? (
            <div className="space-y-2 p-2" aria-busy>
              <Skeleton className="h-12 w-full" />
              <Skeleton className="h-12 w-full" />
            </div>
          ) : list.isError ? (
            <p className="px-2 py-6 text-center text-xs text-muted-foreground">
              {t('notifications.loadErrorMessage')}
            </p>
          ) : items.length === 0 ? (
            <p className="px-2 py-6 text-center text-xs text-muted-foreground">
              {t('notifications.emptyMessage')}
            </p>
          ) : (
            <ul className="flex flex-col gap-1">
              {items.map((notification) => (
                <NotificationRow
                  key={notification.id}
                  notification={notification}
                  locale={locale}
                />
              ))}
            </ul>
          )}
        </div>
        <DropdownMenuSeparator />
        <DropdownMenuItem
          onSelect={() => navigate('/app/notifications')}
          className="justify-center text-xs font-medium"
        >
          {t('notifications.viewAllCount', { count: list.data?.count ?? 0 })}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
