import * as React from 'react'
import { useTranslation } from 'react-i18next'
import { Inbox, type LucideIcon } from 'lucide-react'

import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'

/**
 * État vide : illustration légère (icône), message, action optionnelle.
 * Chaque écran a son état vide — jamais de zone blanche muette.
 */
interface EmptyStateProps extends React.ComponentProps<'div'> {
  /** Titre de l'état vide ; défaut : libellé i18n générique. */
  title?: string
  /** Message d'explication sous le titre. */
  message?: string
  /** Icône d'illustration (trait fin) ; défaut : boîte vide. */
  icon?: LucideIcon
  /** Libellé de l'action (« Créer une séance »…). */
  actionLabel?: string
  /** Action associée au libellé. */
  onAction?: () => void
}

function EmptyState({
  className,
  title,
  message,
  icon: Icon = Inbox,
  actionLabel,
  onAction,
  ...props
}: EmptyStateProps) {
  const { t } = useTranslation()

  return (
    <div
      className={cn(
        'flex flex-col items-center justify-center gap-3 rounded-lg border border-dashed border-border bg-card/50 px-6 py-12 text-center',
        className,
      )}
      {...props}
    >
      <span className="flex size-12 items-center justify-center rounded-full bg-muted">
        <Icon aria-hidden="true" className="size-6 text-muted-foreground" />
      </span>
      <div className="flex flex-col gap-1">
        <p className="text-subheading font-semibold tracking-tight">
          {title ?? t('emptyState.defaultTitle')}
        </p>
        {message ? <p className="max-w-prose text-sm text-muted-foreground">{message}</p> : null}
      </div>
      {actionLabel && onAction ? (
        <Button type="button" variant="secondary" size="sm" onClick={onAction}>
          {actionLabel}
        </Button>
      ) : null}
    </div>
  )
}

export { EmptyState, type EmptyStateProps }
