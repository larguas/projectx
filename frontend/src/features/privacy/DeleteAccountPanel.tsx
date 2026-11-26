import { useState } from 'react'
import { Link, useNavigate } from 'react-router'
import { toast } from 'sonner'
import { useTranslation } from 'react-i18next'
import { Loader2, Trash2 } from 'lucide-react'

import { ApiError } from '@/api/client'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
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
import { signOutLocal } from '@/features/authentication/refresh'
import { useActiveAthleteStore } from '@/stores/activeAthleteStore'

import { deleteAccount } from './privacyApi'

/** Codes d'erreur stables du backend à mapper sur des champs du formulaire. */
const FIELD_ERROR_CODES = {
  confirmation: 'invalid_confirmation',
  password: 'invalid_password',
} as const

/**
 * « Supprimer mon compte » (F20) : suppression et anonymisation définitives du
 * compte (irréversible). Le mot de confirmation et le mot de passe sont
 * vérifiés par le BACKEND — jamais côté client. En cas de succès, la session
 * locale est effacée (déconnexion propre) puis l'app redirige vers /login.
 */
export function DeleteAccountPanel() {
  const { t } = useTranslation()
  const navigate = useNavigate()

  const [password, setPassword] = useState('')
  const [dialogOpen, setDialogOpen] = useState(false)
  const [confirmation, setConfirmation] = useState('')
  const [isDeleting, setIsDeleting] = useState(false)
  const [fieldErrors, setFieldErrors] = useState<{
    password?: string
    confirmation?: string
  }>({})
  const [generalError, setGeneralError] = useState<string | null>(null)

  const passwordTooShort = password.length > 0 && password.length < 8

  const resetErrors = () => {
    setFieldErrors({})
    setGeneralError(null)
  }

  const openDialog = () => {
    resetErrors()
    setConfirmation('')
    setDialogOpen(true)
  }

  const submit = async () => {
    if (isDeleting) return // Protection contre le double envoi.
    setIsDeleting(true)
    setFieldErrors({})
    setGeneralError(null)
    try {
      await deleteAccount(password, confirmation)
      // Session locale effacée (refresh token + store + notification aux autres onglets).
      signOutLocal()
      // L'utilisateur est supprimé : aucun profil sportif actif à conserver.
      useActiveAthleteStore.getState().setActiveAthlete(null)
      toast(t('privacy.delete.successToast'))
      setDialogOpen(false)
      navigate('/login', { replace: true })
    } catch (error) {
      if (error instanceof ApiError && error.status === 400) {
        const code = error.code
        if (code === FIELD_ERROR_CODES.confirmation) {
          setFieldErrors({ confirmation: t('privacy.delete.errors.confirmation') })
        } else if (code === FIELD_ERROR_CODES.password) {
          setFieldErrors({ password: t('privacy.delete.errors.password') })
        } else {
          setGeneralError(t('privacy.delete.errors.server'))
        }
      } else if (error instanceof ApiError && error.status === 0) {
        setGeneralError(t('privacy.delete.errors.network'))
      } else {
        setGeneralError(t('privacy.delete.errors.server'))
      }
    } finally {
      setIsDeleting(false)
    }
  }

  return (
    <Card>
      <CardHeader className="space-y-1.5">
        <CardTitle>{t('privacy.delete.title')}</CardTitle>
        <CardDescription>{t('privacy.delete.description')}</CardDescription>
      </CardHeader>
      <CardContent className="space-y-5">
        {/* Conséquences de la suppression */}
        <div className="rounded-lg border border-border bg-muted/40 p-4">
          <h2 className="text-sm font-semibold text-foreground">
            {t('privacy.delete.consequencesTitle')}
          </h2>
          <ul className="mt-2 list-disc space-y-1 pl-5 text-sm text-muted-foreground">
            <li>{t('privacy.delete.consequences.accountDeactivated')}</li>
            <li>{t('privacy.delete.consequences.grantsRevoked')}</li>
            <li>{t('privacy.delete.consequences.anonymized')}</li>
            <li>{t('privacy.delete.consequences.auditKept')}</li>
            <li>{t('privacy.delete.consequences.consentsDeleted')}</li>
          </ul>
          <Link
            to="/legal/confidentialite"
            className="mt-3 inline-block text-sm text-link underline-offset-4 hover:underline"
          >
            {t('privacy.delete.conservationLink')}
          </Link>
        </div>

        {/* Mot de passe */}
        <div className="space-y-1.5">
          <Label htmlFor="privacy-account-password">{t('privacy.delete.passwordLabel')}</Label>
          <Input
            id="privacy-account-password"
            type="password"
            autoComplete="current-password"
            placeholder={t('privacy.delete.passwordPlaceholder')}
            value={password}
            onChange={(event) => {
              setPassword(event.target.value)
              resetErrors()
            }}
            aria-invalid={passwordTooShort}
            aria-describedby={passwordTooShort ? 'privacy-account-password-error' : undefined}
          />
          {passwordTooShort ? (
            <p
              id="privacy-account-password-error"
              role="alert"
              className="text-sm text-destructive"
            >
              {t('privacy.delete.passwordTooShort')}
            </p>
          ) : null}
        </div>

        <Button
          variant="destructive"
          onClick={openDialog}
          disabled={password.length < 8 || isDeleting}
        >
          <Trash2 aria-hidden />
          {t('privacy.delete.deleteButton')}
        </Button>
      </CardContent>

      {/* Dialogue de confirmation irréversible */}
      <Dialog
        open={dialogOpen}
        onOpenChange={(open) => !open && !isDeleting && setDialogOpen(false)}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t('privacy.delete.dialogTitle')}</DialogTitle>
            <DialogDescription>{t('privacy.delete.dialogMessage')}</DialogDescription>
          </DialogHeader>
          <div className="space-y-1.5">
            <Label htmlFor="privacy-account-confirmation">
              {t('privacy.delete.confirmationLabel')}
            </Label>
            <Input
              id="privacy-account-confirmation"
              value={confirmation}
              autoComplete="off"
              placeholder={t('privacy.delete.confirmationPlaceholder')}
              onChange={(event) => {
                setConfirmation(event.target.value)
                setFieldErrors({})
                setGeneralError(null)
              }}
              aria-invalid={Boolean(fieldErrors.confirmation)}
              aria-describedby={
                fieldErrors.confirmation ? 'privacy-account-confirmation-error' : undefined
              }
            />
            {fieldErrors.confirmation ? (
              <p
                id="privacy-account-confirmation-error"
                role="alert"
                className="text-sm text-destructive"
              >
                {fieldErrors.confirmation}
              </p>
            ) : null}
          </div>
          {fieldErrors.password ? (
            <p role="alert" className="text-sm text-destructive">
              {fieldErrors.password}
            </p>
          ) : null}
          {generalError ? (
            <p role="alert" className="text-sm text-destructive">
              {generalError}
            </p>
          ) : null}
          <DialogFooter>
            <Button variant="ghost" onClick={() => setDialogOpen(false)} disabled={isDeleting}>
              {t('privacy.delete.cancel')}
            </Button>
            <Button
              variant="destructive"
              onClick={() => void submit()}
              disabled={isDeleting || confirmation.trim().length === 0}
            >
              {isDeleting ? (
                <Loader2 aria-hidden className="animate-spin" />
              ) : (
                <Trash2 aria-hidden />
              )}
              {isDeleting ? t('privacy.delete.deleting') : t('privacy.delete.confirmButton')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Card>
  )
}
