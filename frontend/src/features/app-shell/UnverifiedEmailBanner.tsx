import { MailWarning } from 'lucide-react'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'

import { ApiError } from '@/api/client'
import { Button } from '@/components/ui/button'
import { resendVerificationRequest } from '@/features/authentication/authApi'
import { useAuth } from '@/features/authentication/useAuth'

type ResendState = 'idle' | 'sending' | 'sent' | 'throttled' | 'error'

/**
 * Bandeau « e-mail non vérifié » (F05) : rappelle que le partage et l'export
 * restent limités, avec renvoi de l'e-mail throttlé côté backend (3/min).
 */
export function UnverifiedEmailBanner() {
  const { t } = useTranslation()
  const { user, isEmailVerified } = useAuth()
  const [resendState, setResendState] = useState<ResendState>('idle')

  if (!user || isEmailVerified) return null

  const onResend = async () => {
    if (resendState === 'sending') return
    setResendState('sending')
    try {
      await resendVerificationRequest(user.email)
      setResendState('sent')
    } catch (error) {
      setResendState(error instanceof ApiError && error.status === 429 ? 'throttled' : 'error')
    }
  }

  return (
    <div
      role="status"
      className="flex flex-col gap-3 border-b border-border/60 bg-warning/10 px-4 py-3 sm:flex-row sm:items-center sm:justify-between sm:px-6"
    >
      <div className="flex items-start gap-3">
        <MailWarning className="mt-0.5 size-4 shrink-0 text-warning" aria-hidden />
        <div>
          <p className="text-sm font-medium text-warning">{t('appShell.unverifiedBanner.title')}</p>
          {/* text-foreground (et non muted) : sur la teinte bg-warning/10,
              muted-foreground passe sous 4,5:1 en thème clair. */}
          <p className="text-sm text-foreground">{t('appShell.unverifiedBanner.message')}</p>
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-3 sm:ml-4">
        {resendState === 'sent' || resendState === 'throttled' ? (
          <p className="text-sm text-muted-foreground">
            {resendState === 'sent'
              ? t('appShell.unverifiedBanner.sent')
              : t('auth.errors.rateLimited')}
          </p>
        ) : null}
        <Button
          size="sm"
          variant="secondary"
          onClick={() => void onResend()}
          disabled={resendState === 'sending'}
        >
          {resendState === 'sending'
            ? t('auth.register.resending')
            : t('appShell.unverifiedBanner.resendButton')}
        </Button>
      </div>
    </div>
  )
}
