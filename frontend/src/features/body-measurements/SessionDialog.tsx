/**
 * F24 — Dialogue de saisie d'une séance de mensurations (création ou
 * modification), pattern `LogWeightDialog`.
 *
 * Le corps du dialogue est le mannequin (`MeasurementCanvas`) + la liste des
 * points de la vue courante (`SiteValueList`) : clic sur un marqueur =
 * focalisation du champ correspondant (parité corps/liste). Règles miroir du
 * backend (feature 17) : une séance par jour (409 `entry_exists` → message
 * dédié), pas de date future, au moins une mensuration, bornes PAR point
 * (catalogue) ; `values` en modification = REMPLACEMENT COMPLET.
 *
 * La validation Zod des valeurs est construite depuis le catalogue (bornes
 * dynamiques) ; les erreurs de champs du backend (enveloppe DRF) sont
 * rattachées aux champs via `attachFieldErrors`.
 */

import { useMemo, useState } from 'react'
import { zodResolver } from '@hookform/resolvers/zod'
import type { TFunction } from 'i18next'
import { toast } from 'sonner'
import { useTranslation } from 'react-i18next'
import { useForm } from 'react-hook-form'
import { z } from 'zod'

import { ApiError } from '@/api/client'
import type { components } from '@/api/schema'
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
import { Skeleton } from '@/components/ui/skeleton'
import { Textarea } from '@/components/ui/textarea'
import { attachFieldErrors, authErrorMessage } from '@/features/authentication/authErrors'

import { useCreateMeasurementEntry, useUpdateMeasurementEntry } from './hooks'
import { MeasurementCanvas } from './MeasurementCanvas'
import { SiteValueList } from './SiteValueList'
import type { MeasurementGender, MeasurementView } from './measurement-points'
import type { MeasurementEntry, MeasurementSite } from './measurementsApi'

const NOTES_MAX_LENGTH = 500

interface MeasurementFormValues {
  measured_on: string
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
      .min(1, t('bodyMeasurements.form.dateRequired'))
      .refine((value) => value <= today, t('bodyMeasurements.form.dateFuture')),
    notes: z.string().max(NOTES_MAX_LENGTH, t('bodyMeasurements.form.notesTooLong')),
  })
}

/**
 * Schéma des valeurs : au moins une mensuration, nombres valides, bornes PAR
 * point (catalogue). Les erreurs portent le code du point (champ de la liste)
 * ; « au moins une » remonte au bandeau global.
 */
function buildValuesSchema(t: TFunction, sites: MeasurementSite[]) {
  const byCode = new Map(sites.map((site) => [site.code, site]))
  return z.record(z.string(), z.string()).superRefine((values, ctx) => {
    const entered = Object.entries(values).filter(([, raw]) => raw.trim() !== '')
    if (entered.length === 0) {
      ctx.addIssue({ code: 'custom', message: t('bodyMeasurements.form.atLeastOne') })
      return
    }
    for (const [code, raw] of entered) {
      const site = byCode.get(code)
      if (site === undefined) continue // Code hors catalogue : ignoré (jamais produit).
      const value = Number(raw)
      if (!Number.isFinite(value)) {
        ctx.addIssue({
          code: 'custom',
          path: [code],
          message: t('bodyMeasurements.form.valueInvalid'),
        })
        continue
      }
      if (value < site.min_cm || value > site.max_cm) {
        ctx.addIssue({
          code: 'custom',
          path: [code],
          message: t('bodyMeasurements.form.valueOutOfRange', {
            min: site.min_cm,
            max: site.max_cm,
          }),
        })
      }
    }
  })
}

/** Codes d'erreurs stables du backend → messages dédiés (jamais de message brut). */
function createErrorMessage(error: unknown, t: TFunction): string {
  if (error instanceof ApiError) {
    switch (error.code) {
      case 'entry_exists':
        return t('bodyMeasurements.errors.entryExists')
      case 'validation_error':
        return t('bodyMeasurements.errors.validation')
    }
  }
  return authErrorMessage(error, {
    network: t('auth.errors.network'),
    fallback: t('bodyMeasurements.errors.save'),
  })
}

interface SessionDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  athleteId: string
  /** Séance à modifier ; `undefined` = création. */
  entry?: MeasurementEntry
  /** Catalogue des points (données backend) ; `undefined` = chargement. */
  sites: MeasurementSite[] | undefined
  /** Silhouette par défaut (sexe du profil sportif). */
  defaultGender: MeasurementGender
}

export function SessionDialog({
  open,
  onOpenChange,
  athleteId,
  entry,
  sites,
  defaultGender,
}: SessionDialogProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <SessionDialogBody
          athleteId={athleteId}
          entry={entry}
          sites={sites}
          defaultGender={defaultGender}
          onOpenChange={onOpenChange}
        />
      </DialogContent>
    </Dialog>
  )
}

function SessionDialogBody({
  athleteId,
  entry,
  sites,
  defaultGender,
  onOpenChange,
}: {
  athleteId: string
  entry?: MeasurementEntry
  sites: MeasurementSite[] | undefined
  defaultGender: MeasurementGender
  onOpenChange: (open: boolean) => void
}) {
  const { t } = useTranslation()
  const [formError, setFormError] = useState<string | null>(null)
  const [values, setValues] = useState<Record<string, string>>(() =>
    Object.fromEntries(
      (entry?.values ?? []).map((value) => [value.site_code, String(value.value_cm)]),
    ),
  )
  const [valueErrors, setValueErrors] = useState<Record<string, string>>({})
  const [view, setView] = useState<MeasurementView>('front')
  const [gender, setGender] = useState<MeasurementGender>(defaultGender)
  const [focusedSite, setFocusedSite] = useState<string | null>(null)

  const createEntry = useCreateMeasurementEntry(athleteId)
  const updateEntry = useUpdateMeasurementEntry(athleteId)
  const submitting = createEntry.isPending || updateEntry.isPending

  const form = useForm<MeasurementFormValues>({
    resolver: zodResolver(buildSchema(t)),
    defaultValues: {
      measured_on: entry?.measured_on ?? todayIso(),
      notes: entry?.notes ?? '',
    },
  })

  const valuesSchema = useMemo(
    () => (sites === undefined ? null : buildValuesSchema(t, sites)),
    [sites, t],
  )

  const handleOpenChange = (next: boolean) => {
    if (!next) {
      form.reset()
      setFormError(null)
    }
    onOpenChange(next)
  }

  const onSubmit = async (formValues: MeasurementFormValues) => {
    if (submitting || valuesSchema === null || sites === undefined) return
    setFormError(null)

    // Validation des valeurs (Zod, bornes du catalogue) : les erreurs par
    // point sont affichées sous le champ ; « au moins une » au bandeau.
    const parsed = valuesSchema.safeParse(values)
    if (!parsed.success) {
      const perSite: Record<string, string> = {}
      let global: string | null = null
      for (const issue of parsed.error.issues) {
        const code = issue.path[0]
        if (typeof code === 'string' && code !== '') perSite[code] = issue.message
        else global = issue.message
      }
      setValueErrors(perSite)
      setFormError(global)
      return
    }
    setValueErrors({})

    // Valeurs au format backend, dans l'ordre du catalogue (affichages stables).
    // Les clés sont filtrées sur le catalogue : seules des codes valides
    // (contrat API) atteignent la requête.
    const order = new Map(sites.map((site, index) => [site.code, index]))
    const catalogCodes = new Set(sites.map((site) => site.code))
    const payload = Object.entries(values)
      .filter(([code, raw]) => catalogCodes.has(code) && raw.trim() !== '')
      .map(([code, raw]) => ({
        site_code: code as components['schemas']['SiteCodeEnum'],
        value_cm: Number(raw),
      }))
      .sort((a, b) => (order.get(a.site_code) ?? 0) - (order.get(b.site_code) ?? 0))

    try {
      if (entry === undefined) {
        await createEntry.mutateAsync({
          measured_on: formValues.measured_on,
          notes: formValues.notes.trim(),
          values: payload,
        })
        toast(t('bodyMeasurements.entry.created'))
      } else {
        await updateEntry.mutateAsync({
          entryId: entry.id,
          input: {
            measured_on: formValues.measured_on,
            notes: formValues.notes.trim(),
            values: payload,
          },
        })
        toast(t('bodyMeasurements.entry.updated'))
      }
      handleOpenChange(false)
    } catch (error) {
      if (error instanceof ApiError && attachFieldErrors(form, error, ['measured_on', 'notes'])) {
        // Erreurs rattachées aux champs : pas de bandeau global.
        return
      }
      setFormError(createErrorMessage(error, t))
    }
  }

  if (sites === undefined) {
    return (
      <div className="flex flex-col gap-4" aria-busy>
        <Skeleton className="h-8 w-56" />
        <Skeleton className="mx-auto h-96 w-full max-w-[320px]" />
        <Skeleton className="h-10 w-full" />
      </div>
    )
  }

  return (
    <>
      <DialogHeader>
        <DialogTitle>
          {entry === undefined
            ? t('bodyMeasurements.form.createTitle')
            : t('bodyMeasurements.form.editTitle')}
        </DialogTitle>
        <DialogDescription>{t('bodyMeasurements.form.description')}</DialogDescription>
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
          <Label htmlFor="measurement-date">{t('bodyMeasurements.form.dateLabel')}</Label>
          <Input
            id="measurement-date"
            type="date"
            max={todayIso()}
            {...form.register('measured_on')}
          />
          {form.formState.errors.measured_on ? (
            <p role="alert" className="text-sm text-destructive">
              {form.formState.errors.measured_on.message}
            </p>
          ) : null}
        </div>

        <MeasurementCanvas
          view={view}
          onViewChange={setView}
          gender={gender}
          onGenderChange={setGender}
          sites={sites}
          values={Object.fromEntries(
            Object.entries(values)
              .filter(([, raw]) => raw.trim() !== '')
              .map(([code, raw]) => [code, Number(raw)]),
          )}
          onSitePress={(code) => {
            setFocusedSite(code)
            // Focalisation immédiate si le champ est déjà le dernier focalisé.
            const element = document.getElementById(`measurement-value-${code}`)
            if (element instanceof HTMLInputElement) element.focus()
          }}
        />

        <SiteValueList
          view={view}
          sites={sites}
          values={values}
          errors={valueErrors}
          onChange={(code, value) => {
            setValues((current) => ({ ...current, [code]: value }))
            setValueErrors((current) => {
              if (!(code in current)) return current
              const next = { ...current }
              delete next[code]
              return next
            })
          }}
          focusedSite={focusedSite}
        />

        <div className="space-y-1.5">
          <Label htmlFor="measurement-notes">{t('bodyMeasurements.form.notesLabel')}</Label>
          <Textarea
            id="measurement-notes"
            rows={2}
            placeholder={t('bodyMeasurements.form.notesPlaceholder')}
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
              ? t('bodyMeasurements.form.submitting')
              : entry === undefined
                ? t('bodyMeasurements.form.create')
                : t('bodyMeasurements.form.save')}
          </Button>
        </DialogFooter>
      </form>
    </>
  )
}
