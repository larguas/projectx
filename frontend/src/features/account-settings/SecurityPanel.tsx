import { useMemo, useState } from 'react'
import type { TFunction } from 'i18next'
import { zodResolver } from '@hookform/resolvers/zod'
import { BadgeCheck, MailWarning } from 'lucide-react'
import { toast } from 'sonner'
import { useTranslation } from 'react-i18next'
import { useForm } from 'react-hook-form'
import { z } from 'zod'

import { ApiError } from '@/api/client'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import {
  Form,
  FormControl,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from '@/components/ui/form'
import { Input } from '@/components/ui/input'
import { Separator } from '@/components/ui/separator'
import { resendVerificationRequest } from '@/features/authentication/authApi'
import { attachFieldErrors, authErrorMessage } from '@/features/authentication/authErrors'
import { useAuth } from '@/features/authentication/useAuth'

import { changePassword } from './accountApi'

function buildPasswordSchema(t: TFunction) {
  return z
    .object({
      currentPassword: z.string().min(1, t('auth.validation.required')),
      newPassword: z.string().min(1, t('auth.validation.required')),
      confirmPassword: z.string(),
    })
    .refine((values) => values.newPassword === values.confirmPassword, {
      message: t('settings.security.passwordMismatch'),
      path: ['confirmPassword'],
    })
}

type PasswordValues = z.infer<ReturnType<typeof buildPasswordSchema>>

type ResendState = 'idle' | 'sending' | 'sent' | 'throttled' | 'error'

/**
 * Sécurité du compte (F06) : statut de vérification de l'e-mail avec renvoi
 * throttlé (même machine d'états que le bandeau F05), et changement de mot de
 * passe. Les erreurs backend (`old_password` / `new_password`) sont rattachées
 * aux champs ; la politique de complexité reste autorité du backend.
 */
export function SecurityPanel() {
  const { t } = useTranslation()
  const { user, isEmailVerified } = useAuth()

  const [resendState, setResendState] = useState<ResendState>('idle')
  const [submitting, setSubmitting] = useState(false)
  const [formError, setFormError] = useState<string | null>(null)

  const schema = useMemo(() => buildPasswordSchema(t), [t])
  const form = useForm<PasswordValues>({
    resolver: zodResolver(schema),
    defaultValues: { currentPassword: '', newPassword: '', confirmPassword: '' },
  })

  const onSubmit = async (values: PasswordValues) => {
    if (submitting) return // Protection contre le double envoi.
    setSubmitting(true)
    setFormError(null)
    try {
      await changePassword(values.currentPassword, values.newPassword)
      toast(t('settings.security.changedToast'))
      form.reset()
    } catch (error) {
      if (
        error instanceof ApiError &&
        attachFieldErrors(form, error, {
          old_password: 'currentPassword',
          new_password: 'newPassword',
        })
      ) {
        // Ancien mot de passe incorrect, politique du nouveau non respectée…
      } else {
        setFormError(
          authErrorMessage(error, {
            network: t('auth.errors.network'),
            fallback: t('auth.errors.server'),
          }),
        )
      }
    } finally {
      setSubmitting(false)
    }
  }

  const onResend = async () => {
    if (!user || resendState === 'sending') return
    setResendState('sending')
    try {
      await resendVerificationRequest(user.email)
      setResendState('sent')
    } catch (error) {
      // Throttle backend (3/min) ou échec réseau : message sobre, jamais de jeton.
      setResendState(error instanceof ApiError && error.status === 429 ? 'throttled' : 'error')
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>{t('settings.security.title')}</CardTitle>
        <CardDescription>{t('settings.security.description')}</CardDescription>
      </CardHeader>
      <CardContent className="space-y-6">
        {/* Statut de vérification de l'adresse e-mail. */}
        <div
          role="status"
          className={
            isEmailVerified
              ? 'flex flex-col gap-3 rounded-lg border border-success/30 bg-success/10 p-4 sm:flex-row sm:items-center sm:justify-between'
              : 'flex flex-col gap-3 rounded-lg border border-warning/30 bg-warning/10 p-4 sm:flex-row sm:items-center sm:justify-between'
          }
        >
          <div className="flex items-start gap-3">
            {isEmailVerified ? (
              <BadgeCheck className="mt-0.5 size-4 shrink-0 text-success" aria-hidden />
            ) : (
              <MailWarning className="mt-0.5 size-4 shrink-0 text-warning" aria-hidden />
            )}
            <div>
              <p
                className={
                  isEmailVerified
                    ? 'text-sm font-medium text-success'
                    : 'text-sm font-medium text-warning'
                }
              >
                {t(
                  isEmailVerified
                    ? 'settings.security.emailVerified'
                    : 'settings.security.emailUnverified',
                )}
              </p>
              {user ? (
                /* text-foreground (et non muted) : le texte est posé sur la teinte
                   bg-success/10, où muted-foreground passe sous 4,5:1 en clair. */
                <p className="text-sm text-foreground">{user.email}</p>
              ) : null}
            </div>
          </div>
          {!isEmailVerified && user ? (
            <div className="flex flex-wrap items-center gap-3 sm:ml-4">
              {resendState === 'sent' || resendState === 'throttled' ? (
                <p className="text-sm text-foreground">
                  {resendState === 'sent'
                    ? t('appShell.unverifiedBanner.sent')
                    : t('auth.errors.rateLimited')}
                </p>
              ) : null}
              {resendState === 'error' ? (
                <p role="alert" className="text-sm text-destructive">
                  {t('auth.errors.server')}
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
          ) : null}
        </div>

        <Separator />

        {/* Changement de mot de passe. */}
        <Form {...form}>
          <form onSubmit={form.handleSubmit(onSubmit)} noValidate className="space-y-4">
            <div>
              <p className="text-sm font-medium">{t('settings.security.passwordTitle')}</p>
              <p className="text-sm text-muted-foreground">
                {t('settings.security.passwordDescription')}
              </p>
            </div>

            {formError ? (
              <p
                role="alert"
                className="rounded-lg border border-destructive/30 bg-destructive/10 px-3 py-2 text-sm text-destructive"
              >
                {formError}
              </p>
            ) : null}

            <FormField
              control={form.control}
              name="currentPassword"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>{t('settings.security.currentPasswordLabel')}</FormLabel>
                  <FormControl>
                    <Input type="password" autoComplete="current-password" {...field} />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
            <div className="grid gap-4 sm:grid-cols-2">
              <FormField
                control={form.control}
                name="newPassword"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>{t('settings.security.newPasswordLabel')}</FormLabel>
                    <FormControl>
                      <Input type="password" autoComplete="new-password" {...field} />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
              <FormField
                control={form.control}
                name="confirmPassword"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>{t('settings.security.confirmPasswordLabel')}</FormLabel>
                    <FormControl>
                      <Input type="password" autoComplete="new-password" {...field} />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
            </div>

            <Button type="submit" disabled={submitting}>
              {submitting ? t('settings.security.changing') : t('settings.security.change')}
            </Button>
          </form>
        </Form>
      </CardContent>
    </Card>
  )
}
