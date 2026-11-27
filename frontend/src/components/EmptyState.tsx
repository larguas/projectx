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
  /** Ton : « default » sur surface claire, « inverse » sur surface sombre immersive. */
  tone?: 'default' | 'inverse'
}

function EmptyState({
  className,
  title,
  message,
  icon: Icon = Inbox,
  actionLabel,
  onAction,
  tone = 'default',
  ...props
}: EmptyStateProps) {
  const { t } = useTranslation()
  const inverse = tone === 'inverse'

  return (
    <div
      className={cn(
        'flex flex-col items-center justify-center gap-3 rounded-lg border border-dashed px-6 py-12 text-center',
        inverse ? 'border-inverse-border bg-inverse-tile/40' : 'border-border bg-card/50',
        className,
      )}
      {...props}
    >
      <span
        className={cn(
          'flex size-12 items-center justify-center rounded-full',
          inverse ? 'bg-inverse-tile' : 'bg-muted',
        )}
      >
        <Icon
          aria-hidden="true"
          className={cn('size-6', inverse ? 'text-inverse-muted' : 'text-muted-foreground')}
        />
      </span>
      <div className="flex flex-col gap-1">
        <p
          className={cn(
            'text-subheading font-semibold tracking-tight',
            inverse && 'text-inverse-foreground',
          )}
        >
          {title ?? t('emptyState.defaultTitle')}
        </p>
        {message ? (
          <p
            className={cn(
              'max-w-prose text-sm',
              inverse ? 'text-inverse-muted' : 'text-muted-foreground',
            )}
          >
            {message}
          </p>
        ) : null}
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
