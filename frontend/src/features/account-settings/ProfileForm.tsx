import { useState } from 'react'
import { zodResolver } from '@hookform/resolvers/zod'
import { toast } from 'sonner'
import { useTranslation } from 'react-i18next'
import { useForm } from 'react-hook-form'
import { z } from 'zod'

import { ApiError } from '@/api/client'
import { ProfilePhotoUploader } from '@/components/profile-photo/ProfilePhotoUploader'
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
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { Separator } from '@/components/ui/separator'
import { attachFieldErrors, authErrorMessage } from '@/features/authentication/authErrors'
import { useAuth } from '@/features/authentication/useAuth'

import { updateProfile } from './accountApi'
import { detectedTimezone, PROFILE_LOCALES, timezoneOptions, type ProfileLocale } from './options'

const profileSchema = z.object({
  firstName: z.string(),
  lastName: z.string(),
  locale: z.enum(PROFILE_LOCALES),
  timezone: z.string().min(1),
})

type ProfileValues = z.infer<typeof profileSchema>

/**
 * Formulaire du profil (F06) : prénom, nom, langue et fuseau. Les erreurs de
 * champs du backend (ex. fuseau IANA invalide) sont rattachées au champ ; le
 * reste remonte en bandeau générique. `updateProfile` synchronise le store de
 * session : le menu utilisateur reflète le nouveau nom immédiatement.
 */
export function ProfileForm() {
  const { t } = useTranslation()
  const { user } = useAuth()

  const [submitting, setSubmitting] = useState(false)
  const [formError, setFormError] = useState<string | null>(null)

  const form = useForm<ProfileValues>({
    resolver: zodResolver(profileSchema),
    defaultValues: {
      firstName: user?.first_name ?? '',
      lastName: user?.last_name ?? '',
      locale: (PROFILE_LOCALES as readonly string[]).includes(user?.locale ?? '')
        ? (user!.locale as ProfileLocale)
        : 'fr',
      timezone: user?.timezone || detectedTimezone(),
    },
  })

  const onSubmit = async (values: ProfileValues) => {
    if (submitting) return // Protection contre le double envoi.
    setSubmitting(true)
    setFormError(null)
    try {
      await updateProfile({
        first_name: values.firstName.trim(),
        last_name: values.lastName.trim(),
        locale: values.locale,
        timezone: values.timezone,
      })
      toast(t('settings.profile.savedToast'))
    } catch (error) {
      if (
        error instanceof ApiError &&
        attachFieldErrors(form, error, ['firstName', 'lastName', 'locale', 'timezone'])
      ) {
        // Erreurs de champs du backend (ex. fuseau inconnu).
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

  return (
    <Card>
      <CardHeader>
        <CardTitle>{t('settings.profile.title')}</CardTitle>
        <CardDescription>{t('settings.profile.description')}</CardDescription>
      </CardHeader>
      <CardContent className="space-y-6">
        <ProfilePhotoUploader photoUrl={user?.photo ?? null} />
        <Separator />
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
                    <FormLabel>{t('settings.profile.firstNameLabel')}</FormLabel>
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
                    <FormLabel>{t('settings.profile.lastNameLabel')}</FormLabel>
                    <FormControl>
                      <Input autoComplete="family-name" {...field} />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <FormField
                control={form.control}
                name="locale"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>{t('settings.profile.localeLabel')}</FormLabel>
                    <Select onValueChange={field.onChange} value={field.value}>
                      <FormControl>
                        <SelectTrigger aria-label={t('settings.profile.localeLabel')}>
                          <SelectValue />
                        </SelectTrigger>
                      </FormControl>
                      <SelectContent>
                        {PROFILE_LOCALES.map((locale) => (
                          <SelectItem key={locale} value={locale}>
                            {locale === 'fr'
                              ? t('settings.preferences.languageFr')
                              : t('settings.preferences.languageEn')}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                    <FormMessage />
                  </FormItem>
                )}
              />
              <FormField
                control={form.control}
                name="timezone"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>{t('settings.profile.timezoneLabel')}</FormLabel>
                    <Select onValueChange={field.onChange} value={field.value}>
                      <FormControl>
                        <SelectTrigger aria-label={t('settings.profile.timezoneLabel')}>
                          <SelectValue />
                        </SelectTrigger>
                      </FormControl>
                      <SelectContent>
                        {timezoneOptions(user?.timezone).map((zone) => (
                          <SelectItem key={zone} value={zone}>
                            {zone}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                    <FormMessage />
                  </FormItem>
                )}
              />
            </div>

            <Button type="submit" disabled={submitting}>
              {submitting ? t('settings.profile.saving') : t('settings.profile.save')}
            </Button>
          </form>
        </Form>
      </CardContent>
    </Card>
  )
}
