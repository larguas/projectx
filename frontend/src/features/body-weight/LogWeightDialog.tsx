/**
 * F22 — Dialogue de saisie d'une pesée (création ou modification).
 *
 * Règles miroir du backend (feature 15) : une pesée par jour (409
 * `entry_exists` → message dédié), pas de date future, masse bornée 20–400 kg.
 * Les erreurs de champs du backend (enveloppe DRF) sont rattachées aux champs.
 */

import { useState } from 'react'
import { zodResolver } from '@hookform/resolvers/zod'
import type { TFunction } from 'i18next'
import { toast } from 'sonner'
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
import { Textarea } from '@/components/ui/textarea'
import { attachFieldErrors, authErrorMessage } from '@/features/authentication/authErrors'

import { useCreateWeightEntry, useUpdateWeightEntry } from './hooks'
import type { WeightEntry } from './bodyWeightApi'

/** Bornes du backend (`WEIGHT_MIN_KG` / `WEIGHT_MAX_KG`). */
const WEIGHT_MIN_KG = 20
const WEIGHT_MAX_KG = 400
const NOTES_MAX_LENGTH = 500

interface WeightFormValues {
  measured_on: string
  /** Absent à la création (champ vide) ; `NaN` si saisie invalide. */
  weight_kg?: number
  notes: string
}

/** Date du jour au format ISO (YYYY-MM-DD), fuseau local. */
function todayIso(): string {
  const now = new Date()
  const month = String(now.getMonth() + 1).padStart(2, '0')
  const day = String(now.getDate()).padStart(2, '0')
  return `${now.getFullYear()}-${month}-${day}`
}

function buildSchema(t: TFunction) {
  const today = todayIso()
  return z.object({
    measured_on: z
      .string()
      .min(1, t('bodyWeight.form.dateRequired'))
      .refine((value) => value <= today, t('bodyWeight.form.dateFuture')),
    // `valueAsNumber` renvoie `NaN` sur champ vide → le nombre rejette la
    // valeur avec le message « requis » (zod v4). `.optional()` aligne le type
    // d'entrée du résolveur sur le formulaire (valeur absente à la création).
    weight_kg: z
      .number({ error: t('bodyWeight.form.weightRequired') })
      .min(WEIGHT_MIN_KG, t('bodyWeight.form.weightTooLow', { min: WEIGHT_MIN_KG }))
      .max(WEIGHT_MAX_KG, t('bodyWeight.form.weightTooHigh', { max: WEIGHT_MAX_KG }))
      .optional(),
    notes: z.string().max(NOTES_MAX_LENGTH, t('bodyWeight.form.notesTooLong')),
  })
}

/** Codes d'erreurs stables du backend → messages dédiés (jamais de message brut). */
function createErrorMessage(error: unknown, t: TFunction): string {
  if (error instanceof ApiError) {
    switch (error.code) {
      case 'entry_exists':
        return t('bodyWeight.errors.entryExists')
      case 'validation_error':
        return t('bodyWeight.errors.validation')
    }
  }
  return authErrorMessage(error, {
    network: t('auth.errors.network'),
    fallback: t('bodyWeight.errors.save'),
  })
}

interface LogWeightDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  athleteId: string
  /** Pesée à modifier ; `undefined` = création. */
  entry?: WeightEntry
}

export function LogWeightDialog({ open, onOpenChange, athleteId, entry }: LogWeightDialogProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <LogWeightBody athleteId={athleteId} entry={entry} onOpenChange={onOpenChange} />
      </DialogContent>
    </Dialog>
  )
}

function LogWeightBody({
  athleteId,
  entry,
  onOpenChange,
}: {
  athleteId: string
  entry?: WeightEntry
  onOpenChange: (open: boolean) => void
}) {
  const { t } = useTranslation()
  const [formError, setFormError] = useState<string | null>(null)

  const createEntry = useCreateWeightEntry(athleteId)
  const updateEntry = useUpdateWeightEntry(athleteId)
  const submitting = createEntry.isPending || updateEntry.isPending

  const form = useForm<WeightFormValues>({
    resolver: zodResolver(buildSchema(t)),
    defaultValues: {
      measured_on: entry?.measured_on ?? todayIso(),
      weight_kg: entry?.weight_kg,
      notes: entry?.notes ?? '',
    },
  })

  const handleOpenChange = (next: boolean) => {
    if (!next) {
      form.reset()
      setFormError(null)
    }
    onOpenChange(next)
  }

  const onSubmit = async (values: WeightFormValues) => {
    if (submitting) return // Protection contre le double envoi.
    // Zod garantit un nombre après validation (le champ vide est rejeté) ;
    // le garde-fou ne sert qu'à TypeScript.
    const weight_kg = values.weight_kg
    if (weight_kg === undefined) return
    setFormError(null)
    try {
      if (entry === undefined) {
        await createEntry.mutateAsync({
          measured_on: values.measured_on,
          weight_kg,
          notes: values.notes.trim(),
        })
        toast(t('bodyWeight.entry.created'))
      } else {
        await updateEntry.mutateAsync({
          entryId: entry.id,
          input: {
            measured_on: values.measured_on,
            weight_kg,
            notes: values.notes.trim(),
          },
        })
        toast(t('bodyWeight.entry.updated'))
      }
      handleOpenChange(false)
    } catch (error) {
      if (
        error instanceof ApiError &&
        attachFieldErrors(form, error, ['measured_on', 'weight_kg', 'notes'])
      ) {
        // Erreurs rattachées aux champs : pas de bandeau global.
        return
      }
      setFormError(createErrorMessage(error, t))
    }
  }

  return (
    <>
      <DialogHeader>
        <DialogTitle>
          {entry === undefined ? t('bodyWeight.form.createTitle') : t('bodyWeight.form.editTitle')}
        </DialogTitle>
        <DialogDescription>{t('bodyWeight.form.description')}</DialogDescription>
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
          <Label htmlFor="weight-date">{t('bodyWeight.form.dateLabel')}</Label>
          <Input id="weight-date" type="date" max={todayIso()} {...form.register('measured_on')} />
          {form.formState.errors.measured_on ? (
            <p role="alert" className="text-sm text-destructive">
              {form.formState.errors.measured_on.message}
            </p>
          ) : null}
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="weight-value">{t('bodyWeight.form.weightLabel')}</Label>
          <div className="relative">
            <Input
              id="weight-value"
              type="number"
              inputMode="decimal"
              step="0.1"
              min={WEIGHT_MIN_KG}
              max={WEIGHT_MAX_KG}
              className="pr-10"
              {...form.register('weight_kg', { valueAsNumber: true })}
            />
            <span
              aria-hidden="true"
              className="pointer-events-none absolute inset-y-0 right-3 flex items-center text-sm text-muted-foreground"
            >
              kg
            </span>
          </div>
          {form.formState.errors.weight_kg ? (
            <p role="alert" className="text-sm text-destructive">
              {form.formState.errors.weight_kg.message}
            </p>
          ) : null}
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="weight-notes">{t('bodyWeight.form.notesLabel')}</Label>
          <Textarea
            id="weight-notes"
            rows={2}
            placeholder={t('bodyWeight.form.notesPlaceholder')}
            {...form.register('notes')}
          />
          {form.formState.errors.notes ? (
            <p role="alert" className="text-sm text-destructive">
              {form.formState.errors.notes.message}
            </p>
          ) : null}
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
              ? t('bodyWeight.form.submitting')
              : entry === undefined
                ? t('bodyWeight.form.create')
                : t('bodyWeight.form.save')}
          </Button>
        </DialogFooter>
      </form>
    </>
  )
}
