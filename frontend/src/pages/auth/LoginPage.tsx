import { useMemo, useState } from 'react'
import type { TFunction } from 'i18next'
import { zodResolver } from '@hookform/resolvers/zod'
import { useTranslation } from 'react-i18next'
import { useForm } from 'react-hook-form'
import { Link, useNavigate, useSearchParams } from 'react-router'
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
import { safeNext } from '@/features/authentication/safeNext'

function buildLoginSchema(t: TFunction) {
  return z.object({
    email: z.email(t('auth.validation.email')),
    password: z.string().min(1, t('auth.validation.required')),
  })
}

type LoginValues = z.infer<ReturnType<typeof buildLoginSchema>>

/** Page de connexion (F05) : erreurs serveur rattachées aux champs, anti-double-envoi. */
export function LoginPage() {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const [searchParams] = useSearchParams()
  const { login } = useAuth()

  // Destination après connexion : uniquement des chemins internes (pas de redirection ouverte).
  const next = safeNext(searchParams.get('next')) ?? '/app'

  const [submitting, setSubmitting] = useState(false)
  const [formError, setFormError] = useState<string | null>(null)

  const schema = useMemo(() => buildLoginSchema(t), [t])
  const form = useForm<LoginValues>({
    resolver: zodResolver(schema),
    defaultValues: { email: '', password: '' },
  })

  const onSubmit = async (values: LoginValues) => {
    if (submitting) return // Protection contre le double envoi.
    setSubmitting(true)
    setFormError(null)
    try {
      await login(values.email, values.password)
      navigate(next, { replace: true })
    } catch (error) {
      if (error instanceof ApiError && attachFieldErrors(form, error, ['email', 'password'])) {
        // Erreurs de champs : affichées sous chaque champ.
      } else {
        setFormError(
          authErrorMessage(error, {
            network: t('auth.errors.network'),
            invalidCredentials: t('auth.errors.invalidCredentials'),
            fallback: t('auth.errors.server'),
          }),
        )
      }
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <AuthCard title={t('auth.login.title')} description={t('auth.login.description')}>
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
                <FormLabel>{t('auth.login.emailLabel')}</FormLabel>
                <FormControl>
                  <Input
                    type="email"
                    autoComplete="email"
                    placeholder={t('auth.login.emailPlaceholder')}
                    {...field}
                  />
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
                <div className="flex items-center justify-between">
                  <FormLabel>{t('auth.login.passwordLabel')}</FormLabel>
                  <Link
                    to="/forgot-password"
                    className="text-sm text-link underline underline-offset-4"
                  >
                    {t('auth.login.forgotLink')}
                  </Link>
                </div>
                <FormControl>
                  <Input type="password" autoComplete="current-password" {...field} />
                </FormControl>
                <FormMessage />
              </FormItem>
            )}
          />

          <Button type="submit" className="w-full" disabled={submitting}>
            {submitting ? t('auth.login.submitting') : t('auth.login.submit')}
          </Button>
        </form>
      </Form>

      <p className="mt-4 text-center text-sm text-muted-foreground">
        {t('auth.login.noAccount')}{' '}
        <Link
          to={`/register?next=${encodeURIComponent(next)}`}
          className="text-link underline underline-offset-4"
        >
          {t('auth.login.registerLink')}
        </Link>
      </p>
    </AuthCard>
  )
}
