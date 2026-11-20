import { useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { zodResolver } from '@hookform/resolvers/zod'
import type { TFunction } from 'i18next'
import { toast } from 'sonner'
import { useTranslation } from 'react-i18next'
import { useForm } from 'react-hook-form'
import { z } from 'zod'

import { ApiError } from '@/api/client'
import { queryKeys } from '@/api/queryKeys'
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
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { Textarea } from '@/components/ui/textarea'
import { athleteDisplayName } from '@/features/athletes/athleteDisplay'
import { useAuthorizedAthletes } from '@/features/athletes/useAuthorizedAthletes'
import { authErrorMessage } from '@/features/authentication/authErrors'

import { createWorkout, type Workout } from './workoutApi'

interface WorkoutFormValues {
  name: string
  athlete: string
  notes: string
}

/** Valeur du sélecteur « sans sportif ». */
const NO_ATHLETE = 'none'

function buildSchema(t: TFunction) {
  return z.object({
    // Même règle que le backend (`CreateWorkoutSerializer` : `name`, max 200).
    name: z
      .string()
      .trim()
      .min(1, t('workouts.errors.nameRequired'))
      .max(200, t('workouts.errors.nameInvalid')),
    athlete: z.string(),
    // Champ optionnel côté backend : chaîne vide autorisée (traduite en `undefined` à l'envoi).
    notes: z.string(),
  })
}

/** Codes d'erreurs stables du backend → messages dédiés (jamais de message brut). */
function createErrorMessage(error: unknown, t: TFunction): string {
  if (error instanceof ApiError) {
    switch (error.code) {
      case 'validation':
        return t('workouts.errors.validation')
      case 'forbidden':
        return t('workouts.errors.athleteForbidden')
    }
  }
  return authErrorMessage(error, {
    network: t('auth.errors.network'),
    fallback: t('auth.errors.server'),
  })
}

/**
 * Création d'un entraînement (F08) : nom, sportif rattaché optionnel
 * (exige `sessions:write` sur le profil), notes. Après création, le plan est
 * ouvert dans le constructeur pour ajouter ses exercices. Le corps du
 * formulaire n'est monté que lorsque le dialogue est ouvert (Radix démonte le
 * contenu à la fermeture) : pas de chargement des sportifs autorisés sinon.
 */
export function WorkoutFormDialog({
  open,
  onOpenChange,
  onCreated,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  /** Callback après création réussie (ouverture du constructeur). */
  onCreated?: (workout: Workout) => void
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <WorkoutFormBody onOpenChange={onOpenChange} onCreated={onCreated} />
      </DialogContent>
    </Dialog>
  )
}

function WorkoutFormBody({
  onOpenChange,
  onCreated,
}: {
  onOpenChange: (open: boolean) => void
  onCreated?: (workout: Workout) => void
}) {
  const { t } = useTranslation()
  const queryClient = useQueryClient()
  const { data: athletes, isPending: athletesPending } = useAuthorizedAthletes()

  const [formError, setFormError] = useState<string | null>(null)
  const [submitting, setSubmitting] = useState(false)

  const form = useForm<WorkoutFormValues>({
    resolver: zodResolver(buildSchema(t)),
    defaultValues: { name: '', athlete: NO_ATHLETE, notes: '' },
  })

  // À la fermeture : état propre pour la prochaine ouverture.
  const handleOpenChange = (next: boolean) => {
    if (!next) {
      form.reset()
      setFormError(null)
    }
    onOpenChange(next)
  }

  const onSubmit = async (values: WorkoutFormValues) => {
    if (submitting) return // Protection contre le double envoi.
    setSubmitting(true)
    setFormError(null)
    try {
      const workout = await createWorkout({
        name: values.name.trim(),
        athlete: values.athlete === NO_ATHLETE ? null : values.athlete,
        // Le schéma généré déclare `notes` requis (défaut backend : chaîne vide).
        notes: values.notes.trim(),
      })
      toast(t('workouts.created'))
      handleOpenChange(false)
      void queryClient.invalidateQueries({ queryKey: queryKeys.workouts.all })
      onCreated?.(workout)
    } catch (error) {
      setFormError(createErrorMessage(error, t))
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <>
      <DialogHeader>
        <DialogTitle>{t('workouts.createTitle')}</DialogTitle>
        <DialogDescription>{t('workouts.createDescription')}</DialogDescription>
      </DialogHeader>

      <form onSubmit={form.handleSubmit(onSubmit)} noValidate className="space-y-5">
        {formError ? (
          <p
            role="alert"
            className="rounded-lg border border-destructive/30 bg-destructive/10 px-3 py-2 text-sm text-destructive"
          >
            {formError}
          </p>
        ) : null}

        <div className="space-y-1.5">
          <label htmlFor="workout-name" className="text-sm font-medium">
            {t('workouts.form.nameLabel')}
          </label>
          <Input
            id="workout-name"
            placeholder={t('workouts.form.namePlaceholder')}
            {...form.register('name')}
          />
          {form.formState.errors.name ? (
            <p role="alert" className="text-sm text-destructive">
              {form.formState.errors.name.message}
            </p>
          ) : null}
        </div>

        <div className="space-y-1.5">
          <label htmlFor="workout-athlete" className="text-sm font-medium">
            {t('workouts.form.athleteLabel')}
          </label>
          <Select
            value={form.watch('athlete')}
            onValueChange={(value) => form.setValue('athlete', value)}
          >
            <SelectTrigger id="workout-athlete">
              <SelectValue placeholder={t('workouts.form.athletePlaceholder')} />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={NO_ATHLETE}>{t('workouts.form.noAthlete')}</SelectItem>
              {(athletes ?? []).map((athlete) => (
                <SelectItem key={athlete.id} value={athlete.id}>
                  {athleteDisplayName(athlete)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        <div className="space-y-1.5">
          <label htmlFor="workout-notes" className="text-sm font-medium">
            {t('workouts.form.notesLabel')}
          </label>
          <Textarea
            id="workout-notes"
            placeholder={t('workouts.form.notesPlaceholder')}
            rows={3}
            {...form.register('notes')}
          />
        </div>

        <DialogFooter>
          <Button
            type="button"
            variant="ghost"
            onClick={() => handleOpenChange(false)}
            disabled={submitting}
          >
            {t('common.close')}
          </Button>
          <Button type="submit" disabled={submitting || athletesPending}>
            {submitting ? t('workouts.submitting') : t('workouts.create')}
          </Button>
        </DialogFooter>
      </form>
    </>
  )
}
