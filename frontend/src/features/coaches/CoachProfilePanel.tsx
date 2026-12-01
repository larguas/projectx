import { useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { zodResolver } from '@hookform/resolvers/zod'
import { toast } from 'sonner'
import { useTranslation } from 'react-i18next'
import { useForm } from 'react-hook-form'
import { z } from 'zod'

import { ApiError } from '@/api/client'
import { queryKeys } from '@/api/queryKeys'
import { ProfilePhotoUploader } from '@/components/profile-photo/ProfilePhotoUploader'
import { ErrorState } from '@/components/ErrorState'
import { Badge } from '@/components/ui/badge'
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
import { Skeleton } from '@/components/ui/skeleton'
import { Textarea } from '@/components/ui/textarea'
import { authErrorMessage } from '@/features/authentication/authErrors'
import { useAuth } from '@/features/authentication/useAuth'

import {
  createCoachProfile,
  getMyCoachProfile,
  updateCoachProfile,
  type CoachProfile,
} from './coachApi'
import { CoachAccessUpgrade } from './CoachAccessUpgrade'

interface CoachValues {
  organizationName: string
  bio: string
}

function buildSchema() {
  return z.object({
    organizationName: z.string(),
    bio: z.string(),
  })
}

/**
 * Formulaire « Profil coach » (F07) : activation (POST, corps optionnel) puis
 * édition (PATCH propriétaire). Les codes d'erreurs stables du backend
 * (`conflict`, `forbidden`, `not_found`) deviennent des messages dédiés.
 */
function CoachProfileForm({
  profile,
  onCreated,
  onGone,
}: {
  /** `null` = mode activation (pas encore de profil). */
  profile: CoachProfile | null
  onCreated: (profile: CoachProfile) => void
  onGone: () => void
}) {
  const { t } = useTranslation()
  const queryClient = useQueryClient()
  const { user } = useAuth()

  const [submitting, setSubmitting] = useState(false)
  const [formError, setFormError] = useState<string | null>(null)

  const form = useForm<CoachValues>({
    resolver: zodResolver(buildSchema()),
    defaultValues: {
      organizationName: profile?.organization_name ?? '',
      bio: profile?.bio ?? '',
    },
  })

  const onSubmit = async (values: CoachValues) => {
    if (submitting) return // Protection contre le double envoi.
    setSubmitting(true)
    setFormError(null)
    const payload = {
      organization_name: values.organizationName.trim(),
      bio: values.bio.trim(),
    }
    try {
      if (profile) {
        const updated = await updateCoachProfile(profile.id, payload)
        // Mise à jour immédiate des caches (le PATCH renvoie le profil complet) :
        // `me` pour ce panneau, `detail` partagé avec l'annuaire.
        queryClient.setQueryData(queryKeys.coaches.me(), updated)
        queryClient.setQueryData(queryKeys.coaches.detail(updated.id), updated)
        toast(t('coachProfile.saved'))
      } else {
        const created = await createCoachProfile(payload)
        onCreated(created)
      }
    } catch (error) {
      if (error instanceof ApiError && error.status === 409) {
        setFormError(t('coachProfile.errors.conflict'))
      } else if (
        error instanceof ApiError &&
        error.status === 403 &&
        error.code === 'subscription_required'
      ) {
        setFormError(t('coachProfile.errors.subscriptionRequired'))
      } else if (error instanceof ApiError && error.status === 403) {
        setFormError(t('coachProfile.errors.forbidden'))
      } else if (error instanceof ApiError && error.status === 404) {
        // Le profil n'existe plus : retour au mode activation.
        onGone()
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
        <div className="flex items-center gap-2">
          <CardTitle>{t(profile ? 'coachProfile.title' : 'coachProfile.activateTitle')}</CardTitle>
          {profile ? <Badge variant="secondary">{t('coachProfile.activeBadge')}</Badge> : null}
        </div>
        <CardDescription>
          {t(profile ? 'coachProfile.description' : 'coachProfile.activateMessage')}
        </CardDescription>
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

            <FormField
              control={form.control}
              name="organizationName"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>{t('coachProfile.form.organizationNameLabel')}</FormLabel>
                  <FormControl>
                    <Input
                      placeholder={t('coachProfile.form.organizationNamePlaceholder')}
                      {...field}
                    />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />

            <FormField
              control={form.control}
              name="bio"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>{t('coachProfile.form.bioLabel')}</FormLabel>
                  <FormControl>
                    <Textarea
                      rows={4}
                      placeholder={t('coachProfile.form.bioPlaceholder')}
                      {...field}
                    />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />

            <Button type="submit" disabled={submitting}>
              {submitting
                ? t('coachProfile.activating')
                : t(profile ? 'coachProfile.save' : 'coachProfile.activateButton')}
            </Button>
          </form>
        </Form>
      </CardContent>
    </Card>
  )
}

/**
 * Section « Profil coach » (F07) : le propre profil est repéré via
 * `GET /coaches/me/` — 200 = mode édition, 404 = mode activation (POST
 * `/coaches/`) ; un profil supprimé côté backend ramène au mode activation.
 * Plus aucune persistance locale d'identifiant.
 */
export function CoachProfilePanel() {
  const queryClient = useQueryClient()

  const { data, isPending, isError, error, refetch } = useQuery({
    queryKey: queryKeys.coaches.me(),
    queryFn: getMyCoachProfile,
  })

  // Le POST renvoie le profil complet : on alimente directement le cache `me`
  // (la requête en erreur 404 repasse au statut succès) et le détail partagé.
  const handleCreated = (profile: CoachProfile) => {
    queryClient.setQueryData(queryKeys.coaches.me(), profile)
    queryClient.setQueryData(queryKeys.coaches.detail(profile.id), profile)
  }

  // Le profil a disparu côté backend (404 au PATCH) : on re-demande `me`,
  // qui renverra 404 → retour au mode activation.
  const handleGone = () => {
    void queryClient.invalidateQueries({ queryKey: queryKeys.coaches.me() })
  }

  if (isPending) {
    return (
      <Card>
        <CardHeader>
          <Skeleton className="h-6 w-48" />
          <Skeleton className="h-4 w-72" />
        </CardHeader>
        <CardContent className="space-y-3" aria-busy>
          <Skeleton className="h-9 w-full sm:w-1/2" />
          <Skeleton className="h-24 w-full" />
        </CardContent>
      </Card>
    )
  }

  if (isError) {
    // `not_found` : abonné Coach mais profil pas encore activé → mode activation.
    if (error instanceof ApiError && error.status === 404) {
      return <CoachProfileForm profile={null} onCreated={handleCreated} onGone={handleGone} />
    }
    // `subscription_required` : pas d'abonnement Coach actif → offre requise.
    if (
      error instanceof ApiError &&
      error.status === 403 &&
      error.code === 'subscription_required'
    ) {
      return <CoachAccessUpgrade />
    }
    return <ErrorState onRetry={() => void refetch()} />
  }

  // `key` : remonté avec les valeurs du profil après activation (les
  // `defaultValues` de React Hook Form ne s'appliquent qu'au montage).
  return (
    <CoachProfileForm key={data.id} profile={data} onCreated={handleCreated} onGone={handleGone} />
  )
}
