import { Link } from 'react-router'
import { useTranslation } from 'react-i18next'
import { Activity, Scale, Share2, CircleDot } from 'lucide-react'

import { cn } from '@/lib/utils'
import { formatDateTime } from '@/features/sessions/format'

import type { Notification } from './api'
import { notificationHref } from './link'

/** Icône par type de notification (best-effort, libellé i18n). */
const TYPE_ICONS: Record<string, typeof Activity> = {
  analysis: Activity,
  grant: Share2,
  weight_checkin: Scale,
}

interface NotificationRowProps {
  notification: Notification
  locale: string
  /** Afficher le CTA « marquer comme lu » (page complète, pas le panneau). */
  showMarkRead?: boolean
  onMarkRead?: (id: string) => void
  className?: string
}

/** Ligne de notification : type (icône + libellé), titre, message, date, lien. */
export function NotificationRow({
  notification,
  locale,
  showMarkRead = false,
  onMarkRead,
  className,
}: NotificationRowProps) {
  const { t } = useTranslation()
  const Icon = TYPE_ICONS[notification.type] ?? CircleDot
  const href = notificationHref(notification)
  const isUnread = notification.read_at === null

  const body = (
    <>
      <span
        className={cn('flex size-9 shrink-0 items-center justify-center rounded-full bg-muted')}
        aria-hidden
      >
        <Icon className="size-4 text-muted-foreground" />
      </span>
      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className="flex items-start gap-2">
          <span className="truncate text-sm font-medium">{notification.title}</span>
          {isUnread ? (
            <>
              <span
                className="mt-1.5 inline-block size-2 shrink-0 rounded-full bg-primary"
                aria-hidden
              />
              <span className="sr-only">{t('notifications.unread')}</span>
            </>
          ) : null}
        </span>
        {notification.message ? (
          <span className="line-clamp-2 text-xs text-muted-foreground">{notification.message}</span>
        ) : null}
        <span className="text-xs text-muted-foreground">
          {formatDateTime(notification.created_at, locale)}
        </span>
      </span>
    </>
  )

  return (
    <li
      className={cn(
        'flex items-center gap-3 rounded-lg px-2 py-2 transition-colors hover:bg-muted/60',
        className,
      )}
    >
      {href ? (
        <Link
          to={href}
          className="flex min-w-0 flex-1 items-center gap-3 rounded-lg outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          {body}
        </Link>
      ) : (
        <div className="flex min-w-0 flex-1 items-center gap-3">{body}</div>
      )}
      {showMarkRead && isUnread && onMarkRead ? (
        <button
          type="button"
          // Mark read must not navigate to the link; never bubbles.
          onClick={(event) => {
            event.stopPropagation()
            onMarkRead(notification.id)
          }}
          className="shrink-0 rounded-md px-2 py-1 text-xs font-medium text-muted-foreground outline-none hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
        >
          {t('notifications.markRead')}
        </button>
      ) : null}
    </li>
  )
}
