/**
 * F24 — Dialogue de saisie des mensurations (création ou modification),
 * pattern `LogWeightDialog`.
 *
 * Le corps du dialogue est le mannequin (`MeasurementCanvas`) + la liste des
 * points de la vue courante (`SiteValueList`) : clic sur un marqueur =
 * focalisation du champ correspondant (parité corps/liste). Règles miroir du
 * backend (feature 17) : une saisie par jour (409 `entry_exists` → message
 * dédié), pas de date future, au moins une mensuration ; `values` en
 * modification = REMPLACEMENT COMPLET.
 *
 * Points BILATÉRAUX (membres) : un sélecteur de côté par point (« les deux
 * côtés », gauche, droite) — un champ (et un marqueur du mannequin) par côté
 * sélectionné ; changer le choix vide les valeurs des côtés retirés. Les
 * valeurs de saisie sont indexées par clé `valueKey(code, side)` (tronc :
 * code seul).
 *
 * AUCUNE borne de valeur : la saisie est libre (le backend ne valide que la
 * précision de stockage). La validation Zod vérifie « au moins une
 * mensuration » et la validité numérique ; les erreurs de champs du backend
 * (enveloppe DRF) sont rattachées aux champs via `attachFieldErrors`.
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
import {
  asSide,
  sidesForChoice,
  valueInputId,
  valueKey,
  type MeasurementGender,
  type MeasurementSide,
  type MeasurementView,
  type SideChoice,
} from './measurement-points'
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

/**
 * Choix de côté déduit des valeurs existantes (édition) : les deux côtés
 * renseignés → « les deux » ; un seul côté → ce côté ; sinon « les deux »
 * (défaut de création). Les points sans valeur partent du défaut.
 */
function deriveSides(entry: MeasurementEntry | undefined): Record<string, SideChoice> {
  const sides: Record<string, SideChoice> = {}
  for (const value of entry?.values ?? []) {
    if (value.side !== 'left' && value.side !== 'right') continue
    const current = sides[value.site_code]
    if (current === undefined) sides[value.site_code] = value.side
    else if (current !== value.side) sides[value.site_code] = 'both'
  }
  return sides
}

/** Filtre un enregistrement `valueKey → valeur` sur les côtés conservés. */
function keepSides(
  record: Readonly<Record<string, string>>,
  kept: ReadonlySet<string>,
): Record<string, string> {
  const next: Record<string, string> = {}
  for (const [key, value] of Object.entries(record)) {
    const separator = key.indexOf(':')
    if (separator === -1 || kept.has(key.slice(separator + 1))) next[key] = value
  }
  return next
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
 * Schéma des valeurs : au moins une mensuration, nombres valides. AUCUNE
 * borne (la saisie est libre — règle produit). Les erreurs portent la clé
 * `valueKey` du champ de la liste ; « au moins une » remonte au bandeau
 * global. La cohérence côté/catalogue est garantie par construction (les clés
 * sont dérivées du catalogue + du choix de côté).
 */
function buildValuesSchema(t: TFunction) {
  return z.record(z.string(), z.string()).superRefine((values, ctx) => {
    const entered = Object.entries(values).filter(([, raw]) => raw.trim() !== '')
    if (entered.length === 0) {
      ctx.addIssue({ code: 'custom', message: t('bodyMeasurements.form.atLeastOne') })
      return
    }
    for (const [key, raw] of entered) {
      if (!Number.isFinite(Number(raw))) {
        ctx.addIssue({
          code: 'custom',
          path: [key],
          message: t('bodyMeasurements.form.valueInvalid'),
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
  /** Saisie à modifier ; `undefined` = création. */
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
  // Valeurs indexées par clé `valueKey(code, side)` (tronc : code seul).
  const [values, setValues] = useState<Record<string, string>>(() =>
    Object.fromEntries(
      (entry?.values ?? []).map((value) => [
        valueKey(value.site_code, asSide(value.side)),
        String(value.value_cm),
      ]),
    ),
  )
  const [sides, setSides] = useState<Record<string, SideChoice>>(() => deriveSides(entry))
  const [valueErrors, setValueErrors] = useState<Record<string, string>>({})
  const [view, setView] = useState<MeasurementView>('front')
  const [gender, setGender] = useState<MeasurementGender>(defaultGender)
  const [focusedKey, setFocusedKey] = useState<string | null>(null)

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

  const valuesSchema = useMemo(() => buildValuesSchema(t), [t])

  const handleOpenChange = (next: boolean) => {
    if (!next) {
      form.reset()
      setFormError(null)
    }
    onOpenChange(next)
  }

  /** Changement de côté d'un point bilatéral : vide les côtés retirés. */
  const handleSideChange = (code: string, choice: SideChoice) => {
    setSides((current) => ({ ...current, [code]: choice }))
    const kept = new Set<string>(sidesForChoice(choice))
    setValues((current) => keepSides(current, kept))
    setValueErrors((current) => keepSides(current, kept))
  }

  const onSubmit = async (formValues: MeasurementFormValues) => {
    if (submitting || sites === undefined) return
    setFormError(null)

    // Validation des valeurs (Zod, sans borne) : les erreurs par champ sont
    // affichées sous le champ ; « au moins une » au bandeau.
    const parsed = valuesSchema.safeParse(values)
    if (!parsed.success) {
      const perKey: Record<string, string> = {}
      let global: string | null = null
      for (const issue of parsed.error.issues) {
        const key = issue.path[0]
        if (typeof key === 'string' && key !== '') perKey[key] = issue.message
        else global = issue.message
      }
      setValueErrors(perKey)
      setFormError(global)
      return
    }
    setValueErrors({})

    // Valeurs au format backend, dans l'ordre du catalogue puis côté (gauche
    // puis droite — affichages stables). Tronc : pas de côté. Les codes sont
    // ceux du catalogue (contrat API : le backend revalide).
    const payload: components['schemas']['MeasurementValueInputRequest'][] = []
    for (const site of sites) {
      const siteSides: readonly (MeasurementSide | '')[] = site.bilateral
        ? sidesForChoice(sides[site.code] ?? 'both')
        : ['']
      for (const side of siteSides) {
        const raw = values[valueKey(site.code, side)]
        if (raw === undefined || raw.trim() === '') continue
        payload.push({
          site_code: site.code as components['schemas']['SiteCodeEnum'],
          ...(side === '' ? {} : { side }),
          value_cm: Number(raw),
        })
      }
    }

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
          sides={sides}
          values={Object.fromEntries(
            Object.entries(values)
              .filter(([, raw]) => raw.trim() !== '')
              .map(([key, raw]) => [key, Number(raw)])
              .filter(([, value]) => Number.isFinite(value)),
          )}
          onSitePress={(code, side) => {
            setFocusedKey(valueKey(code, side))
            // Focalisation immédiate si le champ est déjà le dernier focalisé.
            const element = document.getElementById(valueInputId(code, side))
            if (element instanceof HTMLInputElement) element.focus()
          }}
        />

        <SiteValueList
          view={view}
          sites={sites}
          values={values}
          errors={valueErrors}
          sides={sides}
          onChange={(key, value) => {
            setValues((current) => ({ ...current, [key]: value }))
            setValueErrors((current) => {
              if (!(key in current)) return current
              const next = { ...current }
              delete next[key]
              return next
            })
          }}
          onSideChange={handleSideChange}
          focusedKey={focusedKey}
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
