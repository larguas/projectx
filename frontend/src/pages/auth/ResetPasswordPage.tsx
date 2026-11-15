import { useMemo, useState } from 'react'
import type { TFunction } from 'i18next'
import { zodResolver } from '@hookform/resolvers/zod'
import { useTranslation } from 'react-i18next'
import { useForm } from 'react-hook-form'
import { Link, useSearchParams } from 'react-router'
import { z } from 'zod'

import { ApiError } from '@/api/client'
import { Button } from '@/components/ui/button'
import {
  Form,
  FormControl,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from '@/components/ui/form'
import { Input } from '@/components/ui/input'
import { AuthCard } from '@/features/authentication/AuthCard'
import { attachFieldErrors, authErrorMessage } from '@/features/authentication/authErrors'
import { resetPasswordRequest } from '@/features/authentication/authApi'

function buildResetSchema(t: TFunction) {
  return z
    .object({
      // Politique complète (longueur, complexité) : autorité du backend.
      password: z.string().min(1, t('auth.validation.required')),
      confirm: z.string().min(1, t('auth.validation.required')),
    })
    .refine((values) => values.password === values.confirm, {
      message: t('auth.validation.passwordMismatch'),
      path: ['confirm'],
    })
}

type ResetValues = z.infer<ReturnType<typeof buildResetSchema>>

/**
 * Réinitialisation du mot de passe (F05). Le lien d'e-mail du backend pointe
 * vers `/auth/password/reset?uid=…&token=…` ; l'alias de la spec
 * (`/reset-password`) est monté sur la même page. L'un ou l'autre paramètre
 * manquant → lien considéré invalide (message sobre, pas d'appel inutile).
 */
export function ResetPasswordPage() {
  const { t } = useTranslation()
  const [searchParams] = useSearchParams()

  const uid = searchParams.get('uid')
  const token = searchParams.get('token')
  const linkValid = Boolean(uid && token)

  const [done, setDone] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const [formError, setFormError] = useState<string | null>(null)

  const schema = useMemo(() => buildResetSchema(t), [t])
  const form = useForm<ResetValues>({
    resolver: zodResolver(schema),
    defaultValues: { password: '', confirm: '' },
  })

  const onSubmit = async (values: ResetValues) => {
    if (!linkValid || submitting) return // Protection contre le double envoi.
    setSubmitting(true)
    setFormError(null)
    try {
      await resetPasswordRequest(uid as string, token as string, values.password)
      setDone(true)
    } catch (error) {
      if (error instanceof ApiError && error.code === 'invalid_reset_token') {
        setFormError(t('auth.resetPassword.invalidToken'))
      } else if (
        error instanceof ApiError &&
        attachFieldErrors(form, error, { new_password: 'password', password: 'password' })
      ) {
        // Politique mot de passe : erreur rattachée au champ.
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

  if (!linkValid) {
    return (
      <AuthCard title={t('auth.resetPassword.title')}>
        <p role="alert" className="text-sm text-destructive">
          {t('auth.resetPassword.invalidToken')}
        </p>
      </AuthCard>
    )
  }

  if (done) {
    return (
      <AuthCard title={t('auth.resetPassword.successTitle')}>
        <p className="text-sm text-muted-foreground">{t('auth.resetPassword.successMessage')}</p>
        <p className="mt-4 text-center">
          <Link to="/login" className="text-link underline underline-offset-4">
            {t('auth.resetPassword.loginLink')}
          </Link>
        </p>
      </AuthCard>
    )
  }

  return (
    <AuthCard
      title={t('auth.resetPassword.title')}
      description={t('auth.resetPassword.description')}
    >
      <Form {...form}>
        <form onSubmit={form.handleSubmit(onSubmit)} noValidate className="space-y-4">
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
            name="password"
            render={({ field }) => (
              <FormItem>
                <FormLabel>{t('auth.resetPassword.passwordLabel')}</FormLabel>
                <FormControl>
                  <Input type="password" autoComplete="new-password" {...field} />
                </FormControl>
                <FormMessage />
              </FormItem>
            )}
          />

          <FormField
            control={form.control}
            name="confirm"
            render={({ field }) => (
              <FormItem>
                <FormLabel>{t('auth.resetPassword.confirmPasswordLabel')}</FormLabel>
                <FormControl>
                  <Input type="password" autoComplete="new-password" {...field} />
                </FormControl>
                <FormMessage />
              </FormItem>
            )}
          />

          <Button type="submit" className="w-full" disabled={submitting}>
            {submitting ? t('auth.resetPassword.submitting') : t('auth.resetPassword.submit')}
          </Button>
        </form>
      </Form>
    </AuthCard>
  )
}
