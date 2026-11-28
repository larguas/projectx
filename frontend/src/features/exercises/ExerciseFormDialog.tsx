import { useEffect, useState } from 'react'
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
import { authErrorMessage } from '@/features/authentication/authErrors'

import {
  createExercise,
  setExerciseImage,
  updateExercise,
  type Exercise,
  type ExerciseMuscleRole,
  type MovementType,
} from './exerciseApi'
import { ExerciseImagePicker, type ExerciseImageDraft } from './ExerciseImagePicker'
import { MuscleSelector } from './MuscleSelector'

interface ExerciseFormValues {
  name: string
  description: string
  movement_type: MovementType
}

const MOVEMENT_TYPES: readonly MovementType[] = ['compound', 'isolation', 'isometric']

function buildSchema(t: TFunction) {
  return z.object({
    // Même règle que le backend (`CreateExerciseSerializer` : `name`, max 200).
    name: z
      .string()
      .trim()
      .min(1, t('exercises.errors.nameRequired'))
      .max(200, t('exercises.errors.nameInvalid')),
    // Champ optionnel côté backend : chaîne vide autorisée (traduite en `undefined` à l'envoi).
    description: z.string(),
    movement_type: z.enum(MOVEMENT_TYPES),
  })
}

/** Codes d'erreurs stables du backend → messages dédiés (jamais de message brut). */
function formErrorMessage(error: unknown, t: TFunction): string {
  if (error instanceof ApiError) {
    switch (error.code) {
      case 'validation':
        return t('exercises.errors.validation')
      case 'forbidden':
        return t('exercises.errors.forbidden')
    }
  }
  return authErrorMessage(error, {
    network: t('auth.errors.network'),
    fallback: t('auth.errors.server'),
  })
}

/**
 * Création / édition d'un exercice (F08). Les muscles sont gérés par le
 * `MuscleSelector` réutilisable (rôle par muscle) ; la liste envoyée remplace
 * intégralement les liens existants côté backend.
 */
export function ExerciseFormDialog({
  open,
  onOpenChange,
  exercise,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  /** `null` : création ; sinon édition de cet exercice. */
  exercise: Exercise | null
}) {
  const { t } = useTranslation()
  const queryClient = useQueryClient()
  const isEdit = exercise !== null

  const [muscleIds, setMuscleIds] = useState<string[]>([])
  const [roles, setRoles] = useState<Record<string, ExerciseMuscleRole>>({})
  const [formError, setFormError] = useState<string | null>(null)
  const [submitting, setSubmitting] = useState(false)
  const [photoDraft, setPhotoDraft] = useState<ExerciseImageDraft>({ kind: 'none' })

  /** Brouillon initial à l'ouverture (création : aucune photo ; édition : photo courante). */
  const initialPhotoDraft = (): ExerciseImageDraft => {
    if (exercise?.image_url) {
      return exercise.image_library_slug
        ? { kind: 'library', slug: exercise.image_library_slug }
        : { kind: 'keep' }
    }
    return { kind: 'none' }
  }

  const form = useForm<ExerciseFormValues>({
    resolver: zodResolver(buildSchema(t)),
    defaultValues: { name: '', description: '', movement_type: 'compound' },
  })

  // Pré-remplit à l'ouverture : `open` est piloté par le parent, Radix n'appelle
  // pas `onOpenChange` quand la prop change (uniquement sur interaction).
  useEffect(() => {
    if (open && exercise) {
      form.reset({
        name: exercise.name,
        description: exercise.description ?? '',
        movement_type: exercise.movement_type ?? 'compound',
      })
      // Rôles lus tels que renvoyés par le backend (`{id, muscle, role}`).
      setMuscleIds(exercise.muscles.map((entry) => entry.muscle.id))
      setRoles(Object.fromEntries(exercise.muscles.map((entry) => [entry.muscle.id, entry.role])))
      setPhotoDraft(initialPhotoDraft())
      setFormError(null)
    } else if (!open) {
      form.reset()
      setMuscleIds([])
      setRoles({})
      setPhotoDraft({ kind: 'none' })
      setFormError(null)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- reload values only on open transitions
  }, [open, exercise, form])

  const handleOpenChange = (next: boolean) => {
    if (!next) onOpenChange(false)
  }

  const onSubmit = async (values: ExerciseFormValues) => {
    if (submitting) return // Protection contre le double envoi.
    setSubmitting(true)
    setFormError(null)
    const payload = {
      name: values.name.trim(),
      // Le schéma généré déclare `description` requis (défaut backend : chaîne vide).
      description: values.description.trim(),
      movement_type: values.movement_type,
      muscles: muscleIds.map((muscleId) => ({
        muscle: muscleId,
        role: roles[muscleId] ?? 'primary',
      })),
    }
    try {
      let exerciseId: string
      let created: boolean
      if (exercise) {
        await updateExercise(exercise.id, payload)
        exerciseId = exercise.id
        created = false
      } else {
        const createdExercise = await createExercise(payload)
        exerciseId = createdExercise.id
        created = true
      }

      // Photo : changement de brouillon → appel cible (aucun appel si la
      // photo n'a pas changé — édition « keep » ou bibliothèque inchangée).
      const hasImage = exercise?.image_url != null
      if (photoDraft.kind === 'upload') {
        await setExerciseImage(exerciseId, { photo: photoDraft.file })
      } else if (photoDraft.kind === 'library') {
        if (photoDraft.slug !== exercise?.image_library_slug) {
          await setExerciseImage(exerciseId, { library_slug: photoDraft.slug })
        }
      } else if (photoDraft.kind === 'none' && hasImage) {
        await setExerciseImage(exerciseId, { library_slug: null })
      }

      toast(created ? t('exercises.created') : t('exercises.updated'))
      onOpenChange(false)
      void queryClient.invalidateQueries({ queryKey: queryKeys.exercises.all })
    } catch (error) {
      setFormError(formErrorMessage(error, t))
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="max-w-2xl">
        <DialogHeader>
          <DialogTitle>
            {isEdit ? t('exercises.editTitle') : t('exercises.createTitle')}
          </DialogTitle>
          <DialogDescription>
            {isEdit ? t('exercises.editDescription') : t('exercises.createDescription')}
          </DialogDescription>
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
            <label htmlFor="exercise-name" className="text-sm font-medium">
              {t('exercises.form.nameLabel')}
            </label>
            <Input
              id="exercise-name"
              placeholder={t('exercises.form.namePlaceholder')}
              {...form.register('name')}
            />
            {form.formState.errors.name ? (
              <p role="alert" className="text-sm text-destructive">
                {form.formState.errors.name.message}
              </p>
            ) : null}
          </div>

          <div className="space-y-1.5">
            <label htmlFor="exercise-description" className="text-sm font-medium">
              {t('exercises.form.descriptionLabel')}
            </label>
            <Textarea
              id="exercise-description"
              placeholder={t('exercises.form.descriptionPlaceholder')}
              rows={3}
              {...form.register('description')}
            />
          </div>

          <div className="space-y-1.5">
            <label htmlFor="exercise-movement-type" className="text-sm font-medium">
              {t('exercises.form.movementTypeLabel')}
            </label>
            <Select
              value={form.watch('movement_type')}
              onValueChange={(value) => form.setValue('movement_type', value as MovementType)}
            >
              <SelectTrigger id="exercise-movement-type">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {MOVEMENT_TYPES.map((type) => (
                  <SelectItem key={type} value={type}>
                    {t(`exercises.movementTypes.${type}`)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <ExerciseImagePicker
            currentUrl={exercise?.image_url ?? null}
            currentLibrarySlug={exercise?.image_library_slug ?? null}
            value={photoDraft}
            onChange={setPhotoDraft}
          />

          <div className="space-y-1.5">
            <span className="text-sm font-medium">{t('exercises.form.musclesLabel')}</span>
            <MuscleSelector
              value={muscleIds}
              onChange={(ids) => {
                setMuscleIds(ids)
                // Les rôles des muscles décochés sont retirés.
                setRoles((current) =>
                  Object.fromEntries(Object.entries(current).filter(([id]) => ids.includes(id))),
                )
              }}
              withRoles
              roles={roles}
              onRoleChange={(muscleId, role) =>
                setRoles((current) => ({ ...current, [muscleId]: role }))
              }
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
            <Button type="submit" disabled={submitting}>
              {submitting
                ? t('exercises.submitting')
                : isEdit
                  ? t('exercises.save')
                  : t('exercises.create')}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
