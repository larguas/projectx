import { useMemo, useState } from 'react'
import type { TFunction } from 'i18next'
import { zodResolver } from '@hookform/resolvers/zod'
import { useTranslation } from 'react-i18next'
import { useForm } from 'react-hook-form'
import { Link } from 'react-router'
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
import { forgotPasswordRequest } from '@/features/authentication/authApi'

function buildForgotSchema(t: TFunction) {
  return z.object({ email: z.email(t('auth.validation.email')) })
}

type ForgotValues = z.infer<ReturnType<typeof buildForgotSchema>>

/**
 * Page « mot de passe oublié » (F05). La réponse est volontairement identique
 * que le compte existe ou non (pas de révélation d'existence côté serveur) :
 * la page n'affiche donc qu'un seul état de succès.
 */
export function ForgotPasswordPage() {
  const { t } = useTranslation()

  const [sentEmail, setSentEmail] = useState<string | null>(null)
  const [submitting, setSubmitting] = useState(false)
  const [formError, setFormError] = useState<string | null>(null)

  const schema = useMemo(() => buildForgotSchema(t), [t])
  const form = useForm<ForgotValues>({
    resolver: zodResolver(schema),
    defaultValues: { email: '' },
  })

  const onSubmit = async (values: ForgotValues) => {
    if (submitting) return // Protection contre le double envoi.
    setSubmitting(true)
    setFormError(null)
    try {
      await forgotPasswordRequest(values.email)
      setSentEmail(values.email)
    } catch (error) {
      if (error instanceof ApiError && attachFieldErrors(form, error, ['email'])) {
        // Erreur de champ (e-mail invalide…).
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

  if (sentEmail) {
    return (
      <AuthCard title={t('auth.forgotPassword.successTitle')}>
        <p className="text-sm text-muted-foreground">
          {t('auth.forgotPassword.successMessage', { email: sentEmail })}
        </p>
        <p className="mt-4 text-center text-sm text-muted-foreground">
          <Link to="/login" className="text-link underline underline-offset-4">
            {t('auth.forgotPassword.backToLogin')}
          </Link>
        </p>
      </AuthCard>
    )
  }

  return (
    <AuthCard
      title={t('auth.forgotPassword.title')}
      description={t('auth.forgotPassword.description')}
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
            name="email"
            render={({ field }) => (
              <FormItem>
                <FormLabel>{t('auth.forgotPassword.emailLabel')}</FormLabel>
                <FormControl>
                  <Input type="email" autoComplete="email" {...field} />
                </FormControl>
                <FormMessage />
              </FormItem>
            )}
          />

          <Button type="submit" className="w-full" disabled={submitting}>
            {submitting ? t('auth.forgotPassword.submitting') : t('auth.forgotPassword.submit')}
          </Button>
        </form>
      </Form>

      <p className="mt-4 text-center text-sm text-muted-foreground">
        <Link to="/login" className="text-link underline underline-offset-4">
          {t('auth.forgotPassword.backToLogin')}
        </Link>
      </p>
    </AuthCard>
  )
}
