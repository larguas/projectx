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
import { useAuth } from '@/features/authentication/useAuth'
import { AuthCard } from '@/features/authentication/AuthCard'
import { attachFieldErrors, authErrorMessage } from '@/features/authentication/authErrors'
import { resendVerificationRequest } from '@/features/authentication/authApi'
import { safeNext } from '@/features/authentication/safeNext'

function buildRegisterSchema(t: TFunction) {
  return z.object({
    firstName: z.string(),
    lastName: z.string(),
    email: z.email(t('auth.validation.email')),
    // La politique complète (longueur, complexité) est autorité du backend :
    // ses erreurs remontent ici, rattachées au champ.
    password: z.string().min(1, t('auth.validation.required')),
  })
}

type RegisterValues = z.infer<ReturnType<typeof buildRegisterSchema>>

/**
 * Page d'inscription (F05). Le backend crée le compte et envoie l'e-mail de
 * vérification : la page passe ensuite à un état « vérifiez votre boîte mail »
 * avec renvoi limité. Pas de connexion automatique.
 */
export function RegisterPage() {
  const { t } = useTranslation()
  const [searchParams] = useSearchParams()
  const { register } = useAuth()

  const next = safeNext(searchParams.get('next')) ?? '/app'
  const loginHref = `/login?next=${encodeURIComponent(next)}`

  const [registeredEmail, setRegisteredEmail] = useState<string | null>(null)
  const [submitting, setSubmitting] = useState(false)
  const [formError, setFormError] = useState<string | null>(null)
  const [resendState, setResendState] = useState<
    'idle' | 'sending' | 'sent' | 'throttled' | 'error'
  >('idle')

  const schema = useMemo(() => buildRegisterSchema(t), [t])
  const form = useForm<RegisterValues>({
    resolver: zodResolver(schema),
    defaultValues: { firstName: '', lastName: '', email: '', password: '' },
  })

  const onSubmit = async (values: RegisterValues) => {
    if (submitting) return // Protection contre le double envoi.
    setSubmitting(true)
    setFormError(null)
    try {
      await register({
        email: values.email,
        password: values.password,
        first_name: values.firstName || undefined,
        last_name: values.lastName || undefined,
      })
      setRegisteredEmail(values.email)
    } catch (error) {
      if (
        error instanceof ApiError &&
        attachFieldErrors(form, error, ['firstName', 'lastName', 'email', 'password'])
      ) {
        // Erreurs de champs (e-mail déjà utilisé, politique mot de passe…).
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
    if (!registeredEmail || resendState === 'sending') return
    setResendState('sending')
    try {
      await resendVerificationRequest(registeredEmail)
      setResendState('sent')
    } catch (error) {
      // Throttle backend (3/min) ou échec réseau : message sobre, jamais de jeton.
      setResendState(
        error instanceof ApiError && error.status === 429 ? ('throttled' as const) : 'error',
      )
    }
  }

  if (registeredEmail) {
    return (
      <AuthCard title={t('auth.register.successTitle')}>
        <p className="text-sm text-muted-foreground">
          {t('auth.register.successMessage', { email: registeredEmail })}
        </p>
        <div className="mt-4 flex flex-col gap-2">
          <Button
            type="button"
            variant="secondary"
            onClick={onResend}
            disabled={resendState === 'sending'}
          >
            {resendState === 'sending'
              ? t('auth.register.resending')
              : t('auth.register.resendButton')}
          </Button>
          {resendState === 'sent' || resendState === 'throttled' ? (
            <p role="status" className="text-center text-sm text-muted-foreground">
              {resendState === 'sent'
                ? t('auth.register.resendSent')
                : t('auth.errors.rateLimited')}
            </p>
          ) : null}
          {resendState === 'error' ? (
            <p role="alert" className="text-center text-sm text-destructive">
              {t('auth.errors.server')}
            </p>
          ) : null}
        </div>
        <p className="mt-4 text-center text-sm text-muted-foreground">
          <Link to={loginHref} className="text-link underline underline-offset-4">
            {t('auth.register.loginLink')}
          </Link>
        </p>
      </AuthCard>
    )
  }

  return (
    <AuthCard title={t('auth.register.title')} description={t('auth.register.description')}>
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

          <div className="grid gap-4 sm:grid-cols-2">
            <FormField
              control={form.control}
              name="firstName"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>{t('auth.register.firstNameLabel')}</FormLabel>
                  <FormControl>
                    <Input autoComplete="given-name" {...field} />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
            <FormField
              control={form.control}
              name="lastName"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>{t('auth.register.lastNameLabel')}</FormLabel>
                  <FormControl>
                    <Input autoComplete="family-name" {...field} />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
          </div>

          <FormField
            control={form.control}
            name="email"
            render={({ field }) => (
              <FormItem>
                <FormLabel>{t('auth.register.emailLabel')}</FormLabel>
                <FormControl>
                  <Input type="email" autoComplete="email" {...field} />
                </FormControl>
                <FormMessage />
              </FormItem>
            )}
          />

          <FormField
            control={form.control}
            name="password"
            render={({ field }) => (
              <FormItem>
                <FormLabel>{t('auth.register.passwordLabel')}</FormLabel>
                <FormControl>
                  <Input type="password" autoComplete="new-password" {...field} />
                </FormControl>
                <FormMessage />
              </FormItem>
            )}
          />

          <Button type="submit" className="w-full" disabled={submitting}>
            {submitting ? t('auth.register.submitting') : t('auth.register.submit')}
          </Button>
        </form>
      </Form>

      <p className="mt-4 text-center text-sm text-muted-foreground">
        {t('auth.register.haveAccount')}{' '}
        <Link to={loginHref} className="text-link underline underline-offset-4">
          {t('auth.register.loginLink')}
        </Link>
      </p>
    </AuthCard>
  )
}
