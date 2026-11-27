import * as React from 'react'
import { useTranslation } from 'react-i18next'
import { CloudOff } from 'lucide-react'

import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'

/**
 * État d'erreur : message + « Réessayer ». Chaque écran a son état erreur —
 * jamais d'échec silencieux. Le libellé du bouton vient de `common.retry`.
 */
interface ErrorStateProps extends React.ComponentProps<'div'> {
  /** Titre de l'état d'erreur ; défaut : libellé i18n générique. */
  title?: string
  /** Détail de l'erreur (sans divulguer de secret). */
  message?: string
  /** Action « Réessayer » ; si absente, aucun bouton n'est affiché. */
  onRetry?: () => void
  /** Ton : « default » sur surface claire, « inverse » sur surface sombre immersive. */
  tone?: 'default' | 'inverse'
}

function ErrorState({
  className,
  title,
  message,
  onRetry,
  tone = 'default',
  ...props
}: ErrorStateProps) {
  const { t } = useTranslation()
  const inverse = tone === 'inverse'

  return (
    <div
      role="alert"
      className={cn(
        'flex flex-col items-center justify-center gap-3 rounded-lg border px-6 py-12 text-center',
        inverse ? 'border-inverse-border bg-inverse-tile/40' : 'border-border bg-card/50',
        className,
      )}
      {...props}
    >
      <span className="flex size-12 items-center justify-center rounded-full bg-destructive/10">
        <CloudOff aria-hidden="true" className="size-6 text-destructive" />
      </span>
      <div className="flex flex-col gap-1">
        <p className="text-subheading font-semibold tracking-tight text-destructive">
          {title ?? t('errorState.defaultTitle')}
        </p>
        <p
          className={cn(
            'max-w-prose text-sm',
            inverse ? 'text-inverse-muted' : 'text-muted-foreground',
          )}
        >
          {message ?? t('errorState.defaultMessage')}
        </p>
      </div>
      {onRetry ? (
        <Button type="button" variant="secondary" size="sm" onClick={onRetry}>
          {t('common.retry')}
        </Button>
      ) : null}
    </div>
  )
}

export { ErrorState, type ErrorStateProps }
