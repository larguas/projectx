/**
 * F23 — Questionnaire d'objectifs (tâche `plan`).
 *
 * Miroir des bornes du backend (`CoachAiIntakeSerializer`) : objectif ≤ 500
 * caractères, expérience bornée, 1–7 jours/semaine, 15–240 min/séance. Les
 * erreurs de champs DRF sont rattachées aux champs ; les erreurs métier
 * (consentement, caps…) passent par `coachAiErrorMessage`.
 */

import { useState } from 'react'
import { zodResolver } from '@hookform/resolvers/zod'
import type { TFunction } from 'i18next'
import { useTranslation } from 'react-i18next'
import { useForm } from 'react-hook-form'
import { z } from 'zod'

import { ApiError } from '@/api/client'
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
import { Label } from '@/components/ui/label'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { Textarea } from '@/components/ui/textarea'
import { attachFieldErrors } from '@/features/authentication/authErrors'

import { coachAiErrorMessage } from './errors'
import type { CoachAiExperience, PlanIntake } from './coachAiApi'

const GOAL_MAX = 500
const LIMITS_MAX = 500
const NOTES_MAX = 500
const DAYS_MIN = 1
const DAYS_MAX = 7
const MINUTES_MIN = 15
const MINUTES_MAX = 240

const EXPERIENCES: readonly CoachAiExperience[] = ['beginner', 'intermediate', 'advanced']

interface IntakeFormValues {
  goal: string
  experience: CoachAiExperience
  days_per_week: number
  session_minutes: number
  limits: string
  notes: string
}

function buildSchema(t: TFunction) {
  return z.object({
    goal: z
      .string()
      .min(1, t('coachAi.intake.goalRequired'))
      .max(GOAL_MAX, t('coachAi.intake.tooLong', { max: GOAL_MAX })),
    experience: z.enum(EXPERIENCES),
    days_per_week: z
      .number({ error: t('coachAi.intake.daysRequired') })
      .int()
      .min(DAYS_MIN, t('coachAi.intake.daysRange', { min: DAYS_MIN, max: DAYS_MAX }))
      .max(DAYS_MAX, t('coachAi.intake.daysRange', { min: DAYS_MIN, max: DAYS_MAX })),
    session_minutes: z
      .number({ error: t('coachAi.intake.minutesRequired') })
      .int()
      .min(MINUTES_MIN, t('coachAi.intake.minutesRange', { min: MINUTES_MIN, max: MINUTES_MAX }))
      .max(MINUTES_MAX, t('coachAi.intake.minutesRange', { min: MINUTES_MIN, max: MINUTES_MAX })),
    limits: z.string().max(LIMITS_MAX, t('coachAi.intake.tooLong', { max: LIMITS_MAX })),
    notes: z.string().max(NOTES_MAX, t('coachAi.intake.tooLong', { max: NOTES_MAX })),
  })
}

interface IntakeDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  /** Soumission : renvoie une promesse (mise en file) ; le dialogue se ferme
   * si la mise en file aboutit. */
  onSubmit: (intake: PlanIntake) => Promise<void>
}

export function IntakeDialog({ open, onOpenChange, onSubmit }: IntakeDialogProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <IntakeBody onOpenChange={onOpenChange} onSubmit={onSubmit} />
      </DialogContent>
    </Dialog>
  )
}

function IntakeBody({
  onOpenChange,
  onSubmit,
}: {
  onOpenChange: (open: boolean) => void
  onSubmit: (intake: PlanIntake) => Promise<void>
}) {
  const { t } = useTranslation()
  const [formError, setFormError] = useState<string | null>(null)
  const [submitting, setSubmitting] = useState(false)

  const form = useForm<IntakeFormValues>({
    resolver: zodResolver(buildSchema(t)),
    defaultValues: {
      goal: '',
      experience: 'intermediate',
      days_per_week: 3,
      session_minutes: 60,
      limits: '',
      notes: '',
    },
  })

  const handleOpenChange = (next: boolean) => {
    if (!next) {
      form.reset()
      setFormError(null)
    }
    onOpenChange(next)
  }

  const handleSubmit = async (values: IntakeFormValues) => {
    if (submitting) return // Protection contre le double envoi.
    setFormError(null)
    setSubmitting(true)
    try {
      await onSubmit({
        goal: values.goal.trim(),
        experience: values.experience,
        days_per_week: values.days_per_week,
        session_minutes: values.session_minutes,
        ...(values.limits.trim() ? { limits: values.limits.trim() } : {}),
        ...(values.notes.trim() ? { notes: values.notes.trim() } : {}),
      })
      handleOpenChange(false)
    } catch (error) {
      if (
        error instanceof ApiError &&
        attachFieldErrors(form, error, [
          'goal',
          'days_per_week',
          'session_minutes',
          'limits',
          'notes',
        ])
      ) {
        return // Erreurs rattachées aux champs : pas de bandeau global.
      }
      setFormError(coachAiErrorMessage(error, t))
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <>
      <DialogHeader>
        <DialogTitle>{t('coachAi.intake.title')}</DialogTitle>
        <DialogDescription>{t('coachAi.intake.description')}</DialogDescription>
      </DialogHeader>

      <form onSubmit={form.handleSubmit(handleSubmit)} noValidate className="space-y-5">
        {formError ? (
          <p
            role="alert"
            className="rounded-lg border border-destructive/30 bg-destructive/10 px-3 py-2 text-sm text-destructive"
          >
            {formError}
          </p>
        ) : null}

        <div className="space-y-1.5">
          <Label htmlFor="intake-goal">{t('coachAi.intake.goalLabel')}</Label>
          <Textarea
            id="intake-goal"
            rows={2}
            placeholder={t('coachAi.intake.goalPlaceholder')}
            {...form.register('goal')}
          />
          {form.formState.errors.goal ? (
            <p role="alert" className="text-sm text-destructive">
              {form.formState.errors.goal.message}
            </p>
          ) : null}
        </div>

        <div className="grid gap-4 sm:grid-cols-3">
          <div className="space-y-1.5">
            <Label htmlFor="intake-experience">{t('coachAi.intake.experienceLabel')}</Label>
            <Select
              value={form.watch('experience')}
              onValueChange={(value) =>
                form.setValue('experience', value as CoachAiExperience, { shouldValidate: true })
              }
            >
              <SelectTrigger id="intake-experience">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {EXPERIENCES.map((experience) => (
                  <SelectItem key={experience} value={experience}>
                    {t(`coachAi.intake.experiences.${experience}`)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="intake-days">{t('coachAi.intake.daysLabel')}</Label>
            <Input
              id="intake-days"
              type="number"
              min={DAYS_MIN}
              max={DAYS_MAX}
              {...form.register('days_per_week', { valueAsNumber: true })}
            />
            {form.formState.errors.days_per_week ? (
              <p role="alert" className="text-sm text-destructive">
                {form.formState.errors.days_per_week.message}
              </p>
            ) : null}
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="intake-minutes">{t('coachAi.intake.minutesLabel')}</Label>
            <Input
              id="intake-minutes"
              type="number"
              min={MINUTES_MIN}
              max={MINUTES_MAX}
              {...form.register('session_minutes', { valueAsNumber: true })}
            />
            {form.formState.errors.session_minutes ? (
              <p role="alert" className="text-sm text-destructive">
                {form.formState.errors.session_minutes.message}
              </p>
            ) : null}
          </div>
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="intake-limits">{t('coachAi.intake.limitsLabel')}</Label>
          <Textarea
            id="intake-limits"
            rows={2}
            placeholder={t('coachAi.intake.limitsPlaceholder')}
            {...form.register('limits')}
          />
          {form.formState.errors.limits ? (
            <p role="alert" className="text-sm text-destructive">
              {form.formState.errors.limits.message}
            </p>
          ) : null}
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="intake-notes">{t('coachAi.intake.notesLabel')}</Label>
          <Textarea id="intake-notes" rows={2} {...form.register('notes')} />
          {form.formState.errors.notes ? (
            <p role="alert" className="text-sm text-destructive">
              {form.formState.errors.notes.message}
            </p>
          ) : null}
        </div>

        <DialogFooter>
          <Button type="button" variant="secondary" onClick={() => handleOpenChange(false)}>
            {t('coachAi.intake.cancel')}
          </Button>
          <Button type="submit" disabled={submitting}>
            {t('coachAi.intake.submit')}
          </Button>
        </DialogFooter>
      </form>
    </>
  )
}
