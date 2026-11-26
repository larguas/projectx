import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router'
import { CircleCheck, XCircle } from 'lucide-react'

import { Seo } from '@/components/marketing/Seo'
import { Section } from '@/components/Section'
import { Button } from '@/components/ui/button'
import { useAuth } from '@/features/authentication/useAuth'

/** Paramètres de session acceptés (jamais interprétés comme une preuve de paiement). */
const SESSION_PARAM_KEYS = ['session_id', 'checkout_session_id', 'id'] as const

function useSessionId(): string | null {
  const [sessionId, setSessionId] = useState<string | null>(null)

  useEffect(() => {
    const params = new URLSearchParams(window.location.search)
    for (const key of SESSION_PARAM_KEYS) {
      const value = params.get(key)
      if (value) {
        setSessionId(value)
        return
      }
    }
    setSessionId(null)
  }, [])

  return sessionId
}

interface SharedProps {
  /** « success » (retour de paiement) ou « cancel » (annulation). */
  variant: 'success' | 'cancel'
}

/**
 * Page de retour après le checkout du prestataire (F19).
 * - success : copie HONNÊTE — le paiement est hébergé par le prestataire,
 *   rien ne transite par le frontend ; la présence d'un paramètre de session
 *   ne vaut pas preuve de paiement.
 * - cancel : copie honnête — rien n'est prélevé.
 */
function BillingReturnPage({ variant }: SharedProps) {
  const { t } = useTranslation()
  const { status } = useAuth()
  const authenticated = status === 'authenticated'
  const sessionId = useSessionId()

  const isSuccess = variant === 'success'
  const ctaHref = isSuccess ? (authenticated ? '/app/settings/billing' : '/') : '/pricing'

  return (
    <>
      <Seo
        title={t(isSuccess ? 'billing.return.successTitle' : 'billing.return.cancelTitle')}
        description={t(
          isSuccess ? 'billing.return.successMessage' : 'billing.return.cancelMessage',
        )}
      />
      <Section
        tabIndex={-1}
        className="mx-auto flex w-full max-w-(--container-marketing) flex-col items-center gap-6 px-4 py-16 text-center sm:px-6 sm:py-24"
      >
        <span className="flex size-16 items-center justify-center rounded-full bg-primary/10">
          {isSuccess ? (
            <CircleCheck aria-hidden="true" className="size-8 text-primary" />
          ) : (
            <XCircle aria-hidden="true" className="size-8 text-primary" />
          )}
        </span>
        <div className="flex flex-col items-center gap-3">
          <h1 className="text-title font-semibold tracking-tight text-foreground">
            {t(isSuccess ? 'billing.return.successTitle' : 'billing.return.cancelTitle')}
          </h1>
          {isSuccess && sessionId ? (
            <p className="max-w-prose text-sm text-muted-foreground">
              {t('billing.return.successProcessing')}
            </p>
          ) : null}
          <p className="max-w-prose text-base text-muted-foreground">
            {t(isSuccess ? 'billing.return.successMessage' : 'billing.return.cancelMessage')}
          </p>
          {isSuccess ? (
            // TODO(F19) : à retirer quand le prestataire est branché — la
            // configuration du paiement est encore en cours de mise en place.
            <p className="text-xs italic text-muted-foreground/80">
              {t('billing.return.successNotConfigured')}
            </p>
          ) : null}
        </div>
        <Button asChild>
          <Link to={ctaHref}>
            {t(isSuccess ? 'billing.return.successCta' : 'billing.return.cancelCta')}
          </Link>
        </Button>
      </Section>
    </>
  )
}

export function BillingSuccessPage() {
  return <BillingReturnPage variant="success" />
}

export function BillingCancelPage() {
  return <BillingReturnPage variant="cancel" />
}
