import { useEffect, useRef } from 'react'
import { zodResolver } from '@hookform/resolvers/zod'
import { useTranslation } from 'react-i18next'
import { useForm } from 'react-hook-form'
import { z } from 'zod'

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
import { ExerciseThumbnail } from '@/features/exercises/ExerciseThumbnail'

import type { PlanRow, SetLogInput } from '../sessionApi'
import { metricLabel, planSetMetric } from './metricLabel'
import { remainingSets, roundSets, stepSets, type CurrentSetRef, type RunStep } from './steps'

/** Bornes miroir du backend (`SessionSetLogInputSerializer`). */
const MAX_REPS = 999
const MAX_SECONDS = 86400

interface StepValidateDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  /** Étape validée (exercice ou circuit) : ses séries saisies d'un coup. */
  step: RunStep
  /**
   * Validation d'UNE série (exercice isolé, rythme normal) : seul ce set est
   * affiché et journalisé. Absent pour la validation d'un tour de circuit ou
   * la correction d'une étape entière.
   */
  setRef?: CurrentSetRef | null
  /**
   * Tour de circuit à valider (toutes ses stations d'un coup — une série par
   * station). Absent pour la validation mono-série ou la correction.
   */
  round?: number | null
  /** Correction : pré-remplissage depuis les journaux existants (remplacement). */
  correcting: boolean
  /**
   * Fin anticipée (« Fin de l'exercice » / « Fin du circuit ») : l'athlète
   * arrête l'étape pour une raison X ou Y — les séries RESTANTES sont
   * proposées à 0 (modifiables) puis journalisées d'un coup.
   */
  abandon?: boolean
  pending: boolean
  onSubmit: (entries: SetLogInput[]) => void
}

interface SetFormValues {
  actual: string
  weight: string
}

/**
 * Dialogue de validation : un TOUR de circuit (toutes ses stations d'un coup),
 * UNE série (exercice isolé — rythme normal, repos entre chaque série) ou une
 * ÉTAPE entière (correction). Le rythme réel de l'entraînement prime : en
 * circuit on ne s'arrête pas station par station, on valide le tour en une
 * fois ; hors circuit on valide au fil de l'eau. Chaque série montre sa cible
 * résolue (déclaré) et saisit son réel, pré-rempli depuis les cibles du plan
 * (ou les journaux existants en correction). XOR reps/durée par type de série ;
 * poids optionnel (`0` = poids du corps).
 */
export function StepValidateDialog({
  open,
  onOpenChange,
  step,
  setRef = null,
  round = null,
  correcting,
  abandon = false,
  pending,
  onSubmit,
}: StepValidateDialogProps) {
  const { t, i18n } = useTranslation()
  const locale = i18n.language
  const flat = abandon
    ? remainingSets(step)
    : setRef
      ? [{ row: setRef.row, set: setRef.set }]
      : round != null
        ? roundSets(step, round)
        : stepSets(step)

  /** Pré-remplissage : 0 en fin anticipée, journaux en correction, sinon cibles. */
  const defaultValues = {
    sets: flat.map(({ set }) => {
      if (abandon) return { actual: '0', weight: '0' }
      const log = correcting ? set.log : null
      if (log) {
        return {
          actual: String(log.actual_reps ?? log.actual_seconds ?? ''),
          weight: log.actual_weight ?? '',
        }
      }
      return {
        actual:
          set.target_seconds !== null
            ? String(set.target_seconds)
            : set.target_reps !== null
              ? String(set.target_reps)
              : '',
        weight: set.target_weight ?? '',
      }
    }),
  }

  const errorRequired = t('sessionRun.dialog.errorRequired')
  const {
    register,
    handleSubmit,
    reset,
    formState: { errors },
  } = useForm<{ sets: SetFormValues[] }>({
    resolver: zodResolver(
      z.object({
        sets: z
          .array(
            z.object({
              // Entier saisi à la main ; la borne dépend du type de série
              // (reps / secondes tenues) → vérifiée par `superRefine` ci-dessous.
              actual: z
                .string()
                .trim()
                .min(1, errorRequired)
                .refine((v) => /^\d+$/.test(v), errorRequired),
              weight: z
                .string()
                .trim()
                .refine((v) => v === '' || /^\d+([.,]\d{1,2})?$/.test(v), errorRequired),
            }),
          )
          .superRefine((values, ctx) => {
            values.forEach((value, index) => {
              const set = flat[index]?.set
              if (!set) return
              const max = set.target_seconds !== null ? MAX_SECONDS : MAX_REPS
              // Fin anticipée : 0 autorisé (série abandonnée / non réalisée).
              const min = abandon ? 0 : 1
              const n = Number(value.actual)
              if (n < min || n > max) {
                ctx.addIssue({
                  code: z.ZodIssueCode.custom,
                  path: ['sets', index, 'actual'],
                  message: errorRequired,
                })
              }
            })
          }),
      }),
    ),
    defaultValues,
  })

  // Réinitialise à chaque ouverture (l'étape affichée a pu changer).
  useEffect(() => {
    if (open) reset(defaultValues)
    // eslint-disable-next-line react-hooks/exhaustive-deps -- defaultValues reconstruit à chaque rendu
  }, [open, reset])

  // Focus sur la première saisie à l'ouverture (sans `autoFocus`, déconseillé
  // par jsx-a11y) : la saisie commence directement.
  const firstActualRef = useRef<HTMLInputElement>(null)

  const onValid = (values: { sets: SetFormValues[] }) => {
    const entries: SetLogInput[] = flat.map(({ row, set }, index) => {
      const isSeconds = set.target_seconds !== null
      const actual = Number(values.sets[index].actual)
      // Le séparateur décimal saisi à la main (virgule) est normalisé.
      const weight = values.sets[index].weight.trim().replace(',', '.')
      return {
        line_order: row.order,
        set_number: set.set_number,
        actual_reps: isSeconds ? undefined : actual,
        actual_seconds: isSeconds ? actual : undefined,
        actual_weight: weight === '' ? undefined : weight,
      }
    })
    onSubmit(entries)
  }

  /** Séries à afficher, groupées par ligne dans l'ordre du plateau aplati. */
  const groups: Array<{
    row: PlanRow
    sets: Array<{ set: PlanRow['sets'][number]; index: number }>
  }> = []
  flat.forEach(({ row, set }, index) => {
    const last = groups[groups.length - 1]
    if (last && last.row.order === row.order) {
      last.sets.push({ set, index })
    } else {
      groups.push({ row, sets: [{ set, index }] })
    }
  })

  return (
    <Dialog open={open} onOpenChange={(next) => !pending && onOpenChange(next)}>
      <DialogContent
        className="max-w-lg"
        onOpenAutoFocus={(event: Event) => {
          event.preventDefault()
          firstActualRef.current?.focus()
        }}
      >
        <DialogHeader>
          <DialogTitle>
            {abandon
              ? step.kind === 'circuit'
                ? t('sessionRun.dialog.titleCircuit')
                : t('sessionRun.dialog.title')
              : setRef
                ? t('sessionRun.dialog.titleSet', { n: setRef.set.set_number })
                : round != null
                  ? t('sessionRun.dialog.titleRound', { n: round })
                  : step.kind === 'circuit'
                    ? t('sessionRun.dialog.titleCircuit')
                    : t('sessionRun.dialog.title')}
            <span className="mt-1 block text-sm font-normal text-muted-foreground">
              {step.kind === 'circuit' && !setRef
                ? t('sessionRun.step.exercisesCount', { count: step.rows.length })
                : (step.rows[0]?.exercise.name ?? '')}
            </span>
          </DialogTitle>
          <DialogDescription>
            {abandon
              ? step.kind === 'circuit'
                ? t('sessionRun.dialog.abandonDescriptionCircuit')
                : t('sessionRun.dialog.abandonDescription')
              : setRef
                ? t('sessionRun.dialog.descriptionSet')
                : round != null
                  ? t('sessionRun.dialog.descriptionRound')
                  : t('sessionRun.dialog.description')}
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit(onValid)} className="space-y-4" noValidate>
          <div className="max-h-[55vh] space-y-4 overflow-y-auto pr-1">
            {groups.map(({ row, sets }) => (
              <fieldset key={row.order} className="space-y-2">
                {step.kind === 'circuit' ? (
                  <legend className="flex items-center gap-2 text-sm font-medium">
                    <ExerciseThumbnail
                      animationUrl={row.exercise.animation_url}
                      imageUrl={row.exercise.image_url}
                      name={row.exercise.name}
                      className="size-6"
                    />
                    {row.exercise.name}
                  </legend>
                ) : null}
                <ul className="space-y-2">
                  {sets.map(({ set, index }) => {
                    const isSeconds = set.target_seconds !== null
                    const actualId = `step-actual-${index}`
                    const weightId = `step-weight-${index}`
                    // Enregistrement PAR série : le ref combiné délègue à celui
                    // de `register` (sinon le champ n'est jamais enregistré).
                    const actualRegistration = register(`sets.${index}.actual`)
                    const weightRegistration = register(`sets.${index}.weight`)
                    return (
                      <li
                        key={set.set_number}
                        data-testid={`dialog-set-row-${row.order}-${set.set_number}`}
                        className="rounded-lg border border-border p-3"
                      >
                        <div className="flex flex-wrap items-baseline justify-between gap-2">
                          <p className="text-sm font-medium">
                            {t('sessionRun.setLabel', { n: set.set_number })}
                          </p>
                          <p className="text-xs text-muted-foreground">
                            {t('sessionRun.summary.declared')} :{' '}
                            <span className="font-medium text-foreground">
                              {metricLabel(planSetMetric(set), t, locale)}
                            </span>
                          </p>
                        </div>
                        <div className="mt-2 grid grid-cols-2 gap-2">
                          <div className="space-y-1">
                            <Label htmlFor={actualId} className="text-xs">
                              {isSeconds
                                ? t('sessionRun.dialog.actualSeconds')
                                : t('sessionRun.dialog.actualReps')}
                            </Label>
                            <Input
                              id={actualId}
                              type="number"
                              inputMode="numeric"
                              min={abandon ? 0 : 1}
                              max={isSeconds ? MAX_SECONDS : MAX_REPS}
                              step={1}
                              aria-label={t('sessionRun.dialog.ariaActual', {
                                label: isSeconds
                                  ? t('sessionRun.dialog.actualSeconds')
                                  : t('sessionRun.dialog.actualReps'),
                                exercise: row.exercise.name,
                                n: set.set_number,
                              })}
                              aria-invalid={errors.sets?.[index]?.actual !== undefined}
                              {...actualRegistration}
                              ref={(el) => {
                                if (index === 0) firstActualRef.current = el
                                actualRegistration.ref(el)
                              }}
                            />
                            {errors.sets?.[index]?.actual ? (
                              <p className="text-sm text-destructive" role="alert">
                                {errors.sets[index].actual.message}
                              </p>
                            ) : null}
                          </div>
                          <div className="space-y-1">
                            <Label htmlFor={weightId} className="text-xs">
                              {t('sessionRun.dialog.actualWeight')}
                            </Label>
                            <Input
                              id={weightId}
                              type="number"
                              inputMode="decimal"
                              min={0}
                              step="0.01"
                              aria-label={t('sessionRun.dialog.ariaWeight', {
                                exercise: row.exercise.name,
                                n: set.set_number,
                              })}
                              aria-invalid={errors.sets?.[index]?.weight !== undefined}
                              {...weightRegistration}
                            />
                            {errors.sets?.[index]?.weight ? (
                              <p className="text-sm text-destructive" role="alert">
                                {errors.sets[index].weight.message}
                              </p>
                            ) : null}
                          </div>
                        </div>
                      </li>
                    )
                  })}
                </ul>
              </fieldset>
            ))}
          </div>

          <DialogFooter>
            <Button
              type="button"
              variant="ghost"
              disabled={pending}
              onClick={() => onOpenChange(false)}
            >
              {t('sessionRun.dialog.cancel')}
            </Button>
            {/* Fin anticipée : confirmation en rouge franc (token `destructive`)
                — la validation journalise des séries à 0 (non réalisées). */}
            <Button type="submit" disabled={pending} variant={abandon ? 'destructive' : 'default'}>
              {t('sessionRun.dialog.confirm')}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
