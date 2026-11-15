import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Link, useSearchParams } from 'react-router'

import { ApiError } from '@/api/client'
import { Button } from '@/components/ui/button'
import { AuthCard } from '@/features/authentication/AuthCard'
import { verifyEmailRequest } from '@/features/authentication/authApi'

type VerifyState = 'verifying' | 'success' | 'invalid' | 'error'

/**
 * Vérification d'adresse e-mail (F05). Le jeton signé est consommé une seule
 * fois : la vérification se déclenche automatiquement au montage. La promesse
 * est conservée par instance de composant — le double montage StrictMode
 * réutilise l'appel en cours au lieu d'en relancer un second (jeton à usage
 * unique). Le lien du backend pointe vers `/auth/email/verify?token=…`,
 * l'alias de la spec (`/verify-email`) est monté sur la même page.
 */
export function VerifyEmailPage() {
  const { t } = useTranslation()
  const [searchParams] = useSearchParams()
  const token = searchParams.get('token')

  const [state, setState] = useState<VerifyState>(token ? 'verifying' : 'invalid')
  const verifyPromise = useRef<Promise<void> | null>(null)

  useEffect(() => {
    if (!token) return
    if (!verifyPromise.current) {
      verifyPromise.current = verifyEmailRequest(token).then((): void => undefined)
      // Évite un rejet non géré si le composant est démonté avant résolution.
      void verifyPromise.current.catch(() => undefined)
    }
    let active = true
    void verifyPromise.current.then(
      () => {
        if (active) setState('success')
      },
      (error: unknown) => {
        if (!active) return
        setState(
          error instanceof ApiError && error.code === 'invalid_verification_token'
            ? 'invalid'
            : 'error',
        )
      },
    )
    return () => {
      active = false
    }
  }, [token])

  if (state === 'verifying') {
    return (
      <AuthCard title={t('auth.verifyEmail.title')}>
        <p role="status" className="text-sm text-muted-foreground">
          {t('auth.verifyEmail.verifying')}
        </p>
      </AuthCard>
    )
  }

  if (state === 'success') {
    return (
      <AuthCard title={t('auth.verifyEmail.successTitle')}>
        <p className="text-sm text-muted-foreground">{t('auth.verifyEmail.successMessage')}</p>
        <div className="mt-4 flex justify-center">
          <Button asChild>
            <Link to="/login">{t('auth.verifyEmail.loginLink')}</Link>
          </Button>
        </div>
      </AuthCard>
    )
  }

  return (
    <AuthCard title={t('auth.verifyEmail.title')}>
      <p role="alert" className="text-sm text-destructive">
        {state === 'invalid' ? t('auth.verifyEmail.invalidToken') : t('auth.errors.network')}
      </p>
      <div className="mt-4 flex justify-center">
        <Button asChild variant="secondary">
          <Link to="/login">{t('auth.verifyEmail.loginLink')}</Link>
        </Button>
      </div>
    </AuthCard>
  )
}
