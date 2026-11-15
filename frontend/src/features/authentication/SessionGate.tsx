import { type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'

import { useAuth } from './useAuth'

/**
 * Garde de démarrage (F05) : pendant la restauration de session, affiche un
 * écran sobre au lieu de laisser clignoter une redirection vers `/login`.
 * Sans refresh token stocké, le passage est instantané (pas d'écran).
 */
export function SessionGate({ children }: { children: ReactNode }) {
  const { status } = useAuth()
  const { t } = useTranslation()

  if (status === 'restoring') {
    return (
      <div className="flex min-h-dvh items-center justify-center bg-background">
        <div role="status" aria-live="polite" className="flex flex-col items-center gap-4">
          <span
            aria-hidden="true"
            className="size-8 animate-spin rounded-full border-2 border-border border-t-primary"
          />
          <p className="text-sm text-muted-foreground">{t('session.restoring')}</p>
        </div>
      </div>
    )
  }

  return <>{children}</>
}
