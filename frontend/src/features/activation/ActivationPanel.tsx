import { CheckCircle2, XCircle } from 'lucide-react'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useSearchParams } from 'react-router'

import { ApiError } from '@/api/client'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { approveDevice } from '@/features/account-settings/accountApi'
import { useDeviceClientInfo } from './useDeviceClientInfo'

type Phase = 'form' | 'success' | 'denied'
type PendingAction = 'approve' | 'deny'
type ErrorKey =
  'invalidCode' | 'expired' | 'conflict' | 'unauthenticated' | 'rateLimited' | 'network' | 'server'

/** Majuscules automatiques et suppression des espaces (format lisible XXXX-XXXX). */
function normalizeCode(value: string): string {
  return value.toUpperCase().replace(/\s+/g, '')
}

/** Traduit une `ApiError` de l'endpoint d'approbation en clé i18n stable. */
function errorKeyOf(error: unknown): ErrorKey {
  if (error instanceof ApiError) {
    switch (error.status) {
      case 0:
        return 'network'
      case 429:
        return 'rateLimited'
      case 409:
        return 'conflict'
      case 401:
        // Le backend renvoie 400 (`invalid_request`) pour un code inconnu :
        // un 401 ici signifie une session expirée (la relance post-401 a échoué).
        return 'unauthenticated'
      case 400:
        return error.code === 'expired_token' ? 'expired' : 'invalidCode'
      default:
        return error.status >= 500 ? 'server' : 'invalidCode'
    }
  }
  return 'server'
}

/**
 * Approbation du flux « device code » (F06). Le module PC affiche un code ;
 * l'utilisateur, connecté ici, le saisit puis autorise ou refuse. Le code
 * arrive éventuellement pré-rempli via `?code=…` (lien de l'application).
 */
export function ActivationPanel() {
  const { t } = useTranslation()
  const [searchParams] = useSearchParams()
  const [code, setCode] = useState(() => normalizeCode(searchParams.get('code') ?? ''))
  const [phase, setPhase] = useState<Phase>('form')
  const [pendingAction, setPendingAction] = useState<PendingAction | null>(null)
  const [busy, setBusy] = useState(false)
  const [errorKey, setErrorKey] = useState<ErrorKey | null>(null)

  // Identité du client avant approbation : chargée en tâche de fond (debounce),
  // jamais bloquante ; toute erreur garde le message générique.
  const { info: clientInfo } = useDeviceClientInfo(code)
  const clientHeadline = clientInfo
    ? t('activation.clientKnown', { name: clientInfo.client_name })
    : t('activation.clientUnknown')
  const clientMeta = clientInfo
    ? t('activation.clientMeta', {
        type: t(
          clientInfo.client_type === 'pc_agent'
            ? 'activation.clientTypePcAgent'
            : 'activation.clientTypeMobile',
        ),
        version: clientInfo.client_version,
      })
    : null

  const onCodeChange = (value: string) => {
    setCode(normalizeCode(value))
    setErrorKey(null)
  }

  const confirmAction = async (action: PendingAction) => {
    if (busy) return
    setBusy(true)
    setErrorKey(null)
    try {
      await approveDevice(code, action === 'approve')
      setPhase(action === 'approve' ? 'success' : 'denied')
    } catch (error) {
      setErrorKey(errorKeyOf(error))
    } finally {
      setBusy(false)
      setPendingAction(null)
    }
  }

  const reset = () => {
    setCode('')
    setErrorKey(null)
    setPhase('form')
  }

  if (phase === 'success' || phase === 'denied') {
    const success = phase === 'success'
    return (
      <div className="flex flex-col items-center gap-3 py-4 text-center">
        {success ? (
          <CheckCircle2 aria-hidden className="size-10 text-success" />
        ) : (
          <XCircle aria-hidden className="size-10 text-muted-foreground" />
        )}
        <h2 className="text-subheading font-semibold tracking-tight">
          {t(success ? 'activation.successTitle' : 'activation.deniedTitle')}
        </h2>
        <p className="max-w-sm text-sm text-muted-foreground">
          {t(success ? 'activation.successMessage' : 'activation.deniedMessage')}
        </p>
        <Button variant="secondary" onClick={reset}>
          {t('activation.retryWithAnotherCode')}
        </Button>
      </div>
    )
  }

  return (
    <form
      onSubmit={(event) => {
        event.preventDefault()
        setPendingAction('approve')
      }}
    >
      {/* Ce que l'on autorise : identité du client si connue (requête avant
          approbation), sinon message générique — une erreur de cette requête ne
          doit jamais révéler l'existence ni l'état du code. */}
      <div className="mb-4">
        <p className="text-sm text-muted-foreground">{clientHeadline}</p>
        {clientMeta ? <p className="mt-1 text-xs text-muted-foreground/60">{clientMeta}</p> : null}
      </div>
      <div className="space-y-1.5">
        <Label htmlFor="activation-code">{t('activation.codeLabel')}</Label>
        <Input
          id="activation-code"
          value={code}
          onChange={(event) => onCodeChange(event.target.value)}
          placeholder={t('activation.codePlaceholder')}
          autoComplete="off"
          spellCheck={false}
          maxLength={9}
          disabled={busy}
        />
      </div>
      {errorKey ? (
        <p role="alert" className="mt-3 text-sm text-destructive">
          {t(`activation.errors.${errorKey}`)}
        </p>
      ) : null}
      <div className="mt-6 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
        <Button
          type="button"
          variant="secondary"
          disabled={busy || !code}
          onClick={() => setPendingAction('deny')}
        >
          {t('activation.deny')}
        </Button>
        <Button type="submit" disabled={busy || !code}>
          {t('activation.approve')}
        </Button>
      </div>

      <Dialog
        open={pendingAction !== null}
        onOpenChange={(open) => !open && !busy && setPendingAction(null)}
      >
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle>
              {t(pendingAction === 'deny' ? 'activation.deny' : 'activation.approve')}
            </DialogTitle>
            <DialogDescription>{clientHeadline}</DialogDescription>
            {clientMeta ? <p className="text-xs text-muted-foreground/60">{clientMeta}</p> : null}
          </DialogHeader>
          <p className="text-center font-mono text-lg tracking-widest">{code}</p>
          <DialogFooter className="flex-col-reverse gap-2 sm:flex-row">
            <Button
              type="button"
              variant="secondary"
              disabled={busy}
              onClick={() => setPendingAction(null)}
            >
              {t('activation.cancel')}
            </Button>
            <Button
              type="button"
              variant={pendingAction === 'deny' ? 'destructive' : 'default'}
              disabled={busy}
              onClick={() => pendingAction && void confirmAction(pendingAction)}
            >
              {busy
                ? t(pendingAction === 'deny' ? 'activation.denying' : 'activation.approving')
                : t(pendingAction === 'deny' ? 'activation.deny' : 'activation.approve')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </form>
  )
}
