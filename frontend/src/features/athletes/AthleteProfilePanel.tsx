import { useState } from 'react'
import type { TFunction } from 'i18next'
import { zodResolver } from '@hookform/resolvers/zod'
import { useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { useTranslation } from 'react-i18next'
import { useForm } from 'react-hook-form'
import { z } from 'zod'

import { ApiError } from '@/api/client'
import { queryKeys } from '@/api/queryKeys'
import { ProfilePhotoUploader } from '@/components/profile-photo/ProfilePhotoUploader'
import { ErrorState } from '@/components/ErrorState'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import {
  Form,
  FormControl,
  FormDescription,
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
import { Skeleton } from '@/components/ui/skeleton'
import { Textarea } from '@/components/ui/textarea'
import { attachFieldErrors, authErrorMessage } from '@/features/authentication/authErrors'
import { useAuth } from '@/features/authentication/useAuth'

import { createAthlete, findOwnProfile, updateAthlete, type AthleteProfile } from './athleteApi'
import { useAuthorizedAthletes } from './useAuthorizedAthletes'

const HEIGHT_MIN = 30
const HEIGHT_MAX = 250
const WEIGHT_MIN = 10
const WEIGHT_MAX = 400

type SexValue = '' | 'male' | 'female' | 'non_binary'
type SideValue = '' | 'left' | 'right'

interface ProfileValues {
  dateOfBirth: string
  sex: SexValue
  heightCm: string
  weightKg: string
  dominantSide: SideValue
  sport: string
  notes: string
}

/** Plage numérique saisie en texte ; vide = champ non renseigné (→ `null`). */
function inRange(value: number, min: number, max: number) {
  return Number.isFinite(value) && value >= min && value <= max
}

function buildSchema(t: TFunction) {
  return z.object({
    dateOfBirth: z.string().min(1, t('athleteProfile.validation.dateOfBirthRequired')),
    sex: z.enum(['', 'male', 'female', 'non_binary']),
    heightCm: z
      .string()
      .refine(
        (value) => value === '' || inRange(Number(value), HEIGHT_MIN, HEIGHT_MAX),
        t('athleteProfile.validation.heightRange', { min: HEIGHT_MIN, max: HEIGHT_MAX }),
      ),
    weightKg: z
      .string()
      .refine(
        (value) => value === '' || inRange(Number(value), WEIGHT_MIN, WEIGHT_MAX),
        t('athleteProfile.validation.weightRange', { min: WEIGHT_MIN, max: WEIGHT_MAX }),
      ),
    dominantSide: z.enum(['', 'left', 'right']),
    sport: z.string(),
    notes: z.string(),
  })
}

/**
 * Formulaire « Mon profil sportif » (F07) : création à la demande puis édition.
 * Les erreurs de champs du backend sont rattachées aux champs ; le reste
 * remonte en bandeau générique (jamais de message brut).
 */
function AthleteProfileForm({ profile }: { profile: AthleteProfile | null }) {
  const { t } = useTranslation()
  const queryClient = useQueryClient()
  const { user } = useAuth()

  const [submitting, setSubmitting] = useState(false)
  const [formError, setFormError] = useState<string | null>(null)

  const form = useForm<ProfileValues>({
    resolver: zodResolver(buildSchema(t)),
    defaultValues: {
      dateOfBirth: profile?.date_of_birth ?? '',
      sex: (profile?.sex ?? '') as SexValue,
      heightCm: profile?.height_cm == null ? '' : String(profile.height_cm),
      weightKg: profile?.weight_kg == null ? '' : String(profile.weight_kg),
      dominantSide: (profile?.dominant_side ?? '') as SideValue,
      sport: profile?.sport ?? '',
      notes: profile?.notes ?? '',
    },
  })

  const onSubmit = async (values: ProfileValues) => {
    if (submitting) return // Protection contre le double envoi.
    setSubmitting(true)
    setFormError(null)
    const payload = {
      date_of_birth: values.dateOfBirth,
      sex: values.sex,
      height_cm: values.heightCm === '' ? null : Number(values.heightCm),
      weight_kg: values.weightKg === '' ? null : Number(values.weightKg),
      dominant_side: values.dominantSide,
      sport: values.sport.trim(),
      notes: values.notes.trim(),
    }
    try {
      if (profile) {
        await updateAthlete(profile.id, payload)
        toast(t('athleteProfile.saved'))
      } else {
        await createAthlete(payload)
        toast(t('athleteProfile.activated'))
      }
      // Le sélecteur d'athlète actif et les listes partagent ce domaine.
      await queryClient.invalidateQueries({ queryKey: queryKeys.athletes.all })
      // Le poids du profil alimente le suivi pondéral (le backend en fait la
      // pesée du jour) : ce domaine partage la même donnée.
      await queryClient.invalidateQueries({ queryKey: queryKeys.bodyWeight.all })
    } catch (error) {
      if (
        error instanceof ApiError &&
        attachFieldErrors(form, error, {
          date_of_birth: 'dateOfBirth',
          height_cm: 'heightCm',
          weight_kg: 'weightKg',
        })
      ) {
        // Erreurs de champs du backend (ex. date invalide).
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
        <CardTitle>
          {t(profile ? 'athleteProfile.title' : 'athleteProfile.activateTitle')}
        </CardTitle>
        <CardDescription>
          {t(profile ? 'athleteProfile.description' : 'athleteProfile.activateMessage')}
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

            <div className="grid gap-4 sm:grid-cols-2">
              <FormField
                control={form.control}
                name="dateOfBirth"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>{t('athleteProfile.form.dateOfBirthLabel')}</FormLabel>
                    <FormControl>
                      <Input type="date" {...field} />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
              <FormField
                control={form.control}
                name="sex"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>{t('athleteProfile.form.sexLabel')}</FormLabel>
                    <Select onValueChange={field.onChange} value={field.value}>
                      <FormControl>
                        <SelectTrigger aria-label={t('athleteProfile.form.sexLabel')}>
                          <SelectValue />
                        </SelectTrigger>
                      </FormControl>
                      <SelectContent>
                        <SelectItem value="">{t('athleteProfile.form.sexUnspecified')}</SelectItem>
                        <SelectItem value="male">{t('athleteProfile.form.sexMale')}</SelectItem>
                        <SelectItem value="female">{t('athleteProfile.form.sexFemale')}</SelectItem>
                        <SelectItem value="non_binary">
                          {t('athleteProfile.form.sexNonBinary')}
                        </SelectItem>
                      </SelectContent>
                    </Select>
                    <FormMessage />
                  </FormItem>
                )}
              />
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <FormField
                control={form.control}
                name="heightCm"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>{t('athleteProfile.form.heightCmLabel')}</FormLabel>
                    <FormControl>
                      <Input
                        type="number"
                        inputMode="decimal"
                        min={HEIGHT_MIN}
                        max={HEIGHT_MAX}
                        {...field}
                      />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
              <FormField
                control={form.control}
                name="weightKg"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>{t('athleteProfile.form.weightKgLabel')}</FormLabel>
                    <FormControl>
                      <Input
                        type="number"
                        inputMode="decimal"
                        min={WEIGHT_MIN}
                        max={WEIGHT_MAX}
                        {...field}
                      />
                    </FormControl>
                    <FormDescription>{t('athleteProfile.form.weightKgHint')}</FormDescription>
                    <FormMessage />
                  </FormItem>
                )}
              />
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <FormField
                control={form.control}
                name="dominantSide"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>{t('athleteProfile.form.dominantSideLabel')}</FormLabel>
                    <Select onValueChange={field.onChange} value={field.value}>
                      <FormControl>
                        <SelectTrigger aria-label={t('athleteProfile.form.dominantSideLabel')}>
                          <SelectValue />
                        </SelectTrigger>
                      </FormControl>
                      <SelectContent>
                        <SelectItem value="">{t('athleteProfile.form.sideUnspecified')}</SelectItem>
                        <SelectItem value="left">{t('athleteProfile.form.sideLeft')}</SelectItem>
                        <SelectItem value="right">{t('athleteProfile.form.sideRight')}</SelectItem>
                      </SelectContent>
                    </Select>
                    <FormMessage />
                  </FormItem>
                )}
              />
              <FormField
                control={form.control}
                name="sport"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>{t('athleteProfile.form.sportLabel')}</FormLabel>
                    <FormControl>
                      <Input {...field} />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
            </div>

            <FormField
              control={form.control}
              name="notes"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>{t('athleteProfile.form.notesLabel')}</FormLabel>
                  <FormControl>
                    <Textarea
                      rows={4}
                      placeholder={t('athleteProfile.form.notesPlaceholder')}
                      {...field}
                    />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />

            <Button type="submit" disabled={submitting}>
              {submitting
                ? t(profile ? 'athleteProfile.saving' : 'athleteProfile.activating')
                : t(profile ? 'athleteProfile.save' : 'athleteProfile.activateButton')}
            </Button>
          </form>
        </Form>
      </CardContent>
    </Card>
  )
}

/**
 * Section « Mon profil sportif » (F07) : squelette au chargement, état d'erreur
 * avec « Réessayer », création à la demande sinon formulaire pré-rempli. Le
 * propre profil est repéré dans les sportifs autorisés (`email` renseigné).
 */
export function AthleteProfilePanel() {
  const { data, isPending, isError, refetch } = useAuthorizedAthletes()
  const own = findOwnProfile(data ?? [])

  if (isPending) {
    return (
      <Card>
        <CardHeader>
          <Skeleton className="h-6 w-48" />
          <Skeleton className="h-4 w-72" />
        </CardHeader>
        <CardContent className="space-y-3" aria-busy>
          {[0, 1, 2, 3].map((row) => (
            <div key={row} className="flex items-center gap-4">
              <Skeleton className="h-9 w-full sm:w-1/2" />
              <Skeleton className="hidden h-9 flex-1 sm:block" />
            </div>
          ))}
        </CardContent>
      </Card>
    )
  }

  if (isError) {
    return <ErrorState onRetry={() => void refetch()} />
  }

  // `key` : le formulaire est remonté avec les bonnes valeurs après création.
  return <AthleteProfileForm key={own ? own.id : 'new'} profile={own ?? null} />
}
