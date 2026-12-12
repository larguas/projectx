/**
 * F22 — Dialogue de configuration du plan de suivi pondéral.
 *
 * Objectif (optionnel), fréquence de pesée (quotidienne / hebdomadaire /
 * bimensuelle / mensuelle / personnalisée — présentée en liste), intervalle
 * personnalisé (1–180 jours, requis pour « personnalisée ») et rappels. Le PUT
 * backend est tolérant (champs optionnels) mais le formulaire envoie toujours
 * le jeu complet — la règle croisée `custom ↔ intervalle` est validée localement
 * ET côté serveur.
 *
 * Les deux masses/jours optionnels sont portés en chaînes : un champ vide
 * signifie « effacer » (null), jamais « valeur invalide ».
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
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group'
import { Switch } from '@/components/ui/switch'
import { attachFieldErrors, authErrorMessage } from '@/features/authentication/authErrors'
import { cn } from '@/lib/utils'

import { useUpdateWeightPlan } from './hooks'
import type { WeightFrequency, WeightPlan } from './bodyWeightApi'

/** Bornes du backend (`WEIGHT_MIN_KG` / `WEIGHT_MAX_KG`). */
const WEIGHT_MIN_KG = 20
const WEIGHT_MAX_KG = 400
/** Bornes de l'intervalle personnalisé (backend : 1–180 jours). */
const INTERVAL_MIN_DAYS = 1
const INTERVAL_MAX_DAYS = 180

const FREQUENCIES: readonly WeightFrequency[] = ['daily', 'weekly', 'biweekly', 'monthly', 'custom']

interface PlanFormValues {
  /** Chaîne vide = pas d'objectif. */
  target_weight_kg: string
  frequency: WeightFrequency
  /** Chaîne vide = pas d'intervalle (que « personnalisée » exige). */
  custom_interval_days: string
  reminders_enabled: boolean
}

function buildSchema(t: TFunction) {
  return z
    .object({
      target_weight_kg: z.string().superRefine((value, ctx) => {
        if (value === '') return // Sans objectif : valide.
        const parsed = Number(value)
        if (!Number.isFinite(parsed)) {
          ctx.addIssue({ code: 'custom', message: t('bodyWeight.plan.errors.targetInvalid') })
        } else if (parsed < WEIGHT_MIN_KG) {
          ctx.addIssue({
            code: 'custom',
            message: t('bodyWeight.plan.errors.targetTooLow', { min: WEIGHT_MIN_KG }),
          })
        } else if (parsed > WEIGHT_MAX_KG) {
          ctx.addIssue({
            code: 'custom',
            message: t('bodyWeight.plan.errors.targetTooHigh', { max: WEIGHT_MAX_KG }),
          })
        }
      }),
      frequency: z.enum(FREQUENCIES),
      custom_interval_days: z.string(),
      reminders_enabled: z.boolean(),
    })
    .superRefine((values, ctx) => {
      // Règle croisée du backend : l'intervalle est requis pour « personnalisée »
      // (et borné 1–180). Les autres fréquences ignorent le champ.
      if (values.frequency !== 'custom') return
      const addIssue = (message: string) =>
        ctx.addIssue({ code: 'custom', path: ['custom_interval_days'], message })
      if (values.custom_interval_days === '') {
        addIssue(t('bodyWeight.plan.errors.intervalRequired'))
        return
      }
      const parsed = Number(values.custom_interval_days)
      if (!Number.isInteger(parsed)) {
        addIssue(t('bodyWeight.plan.errors.intervalInt'))
      } else if (parsed < INTERVAL_MIN_DAYS) {
        addIssue(t('bodyWeight.plan.errors.intervalTooLow', { min: INTERVAL_MIN_DAYS }))
      } else if (parsed > INTERVAL_MAX_DAYS) {
        addIssue(t('bodyWeight.plan.errors.intervalTooHigh', { max: INTERVAL_MAX_DAYS }))
      }
    })
}

/** Conversion champ → payload : chaîne vide = `null` (effacement). */
function toNullableNumber(value: string): number | null {
  return value === '' ? null : Number(value)
}

function createErrorMessage(error: unknown, t: TFunction): string {
  if (error instanceof ApiError && error.code === 'validation_error') {
    return t('bodyWeight.plan.errors.validation')
  }
  return authErrorMessage(error, {
    network: t('auth.errors.network'),
    fallback: t('bodyWeight.plan.errors.save'),
  })
}

interface PlanDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  athleteId: string
  /** Plan effectif (défauts si jamais personnalisé) — pré-remplit le formulaire. */
  plan: WeightPlan | undefined
}

export function PlanDialog({ open, onOpenChange, athleteId, plan }: PlanDialogProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <PlanBody athleteId={athleteId} plan={plan} onOpenChange={onOpenChange} />
      </DialogContent>
    </Dialog>
  )
}

function PlanBody({
  athleteId,
  plan,
  onOpenChange,
}: {
  athleteId: string
  plan: WeightPlan | undefined
  onOpenChange: (open: boolean) => void
}) {
  const { t } = useTranslation()
  const [formError, setFormError] = useState<string | null>(null)

  const updatePlan = useUpdateWeightPlan(athleteId)

  const form = useForm<PlanFormValues>({
    resolver: zodResolver(buildSchema(t)),
    defaultValues: {
      target_weight_kg:
        plan?.target_weight_kg !== null && plan?.target_weight_kg !== undefined
          ? String(plan.target_weight_kg)
          : '',
      frequency: plan?.frequency ?? 'weekly',
      custom_interval_days:
        plan?.custom_interval_days !== null && plan?.custom_interval_days !== undefined
          ? String(plan.custom_interval_days)
          : '',
      reminders_enabled: plan?.reminders_enabled ?? true,
    },
  })

  const frequency = form.watch('frequency')

  const handleOpenChange = (next: boolean) => {
    if (!next) {
      form.reset()
      setFormError(null)
    }
    onOpenChange(next)
  }

  const onSubmit = async (values: PlanFormValues) => {
    if (updatePlan.isPending) return
    setFormError(null)
    try {
      await updatePlan.mutateAsync({
        target_weight_kg: toNullableNumber(values.target_weight_kg),
        frequency: values.frequency,
        // Les fréquences prédéfinies ignorent l'intervalle côté backend ; on
        // n'envoie rien pour elles (le plan remis à `None` le confirme).
        custom_interval_days:
          values.frequency === 'custom' ? toNullableNumber(values.custom_interval_days) : null,
        reminders_enabled: values.reminders_enabled,
      })
      toast(t('bodyWeight.plan.saved'))
      handleOpenChange(false)
    } catch (error) {
      if (
        error instanceof ApiError &&
        attachFieldErrors(form, error, ['target_weight_kg', 'frequency', 'custom_interval_days'])
      ) {
        return
      }
      setFormError(createErrorMessage(error, t))
    }
  }

  return (
    <>
      <DialogHeader>
        <DialogTitle>{t('bodyWeight.plan.title')}</DialogTitle>
        <DialogDescription>{t('bodyWeight.plan.description')}</DialogDescription>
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
          <Label htmlFor="plan-target">{t('bodyWeight.plan.targetLabel')}</Label>
          <div className="relative">
            <Input
              id="plan-target"
              type="number"
              inputMode="decimal"
              step="0.1"
              min={WEIGHT_MIN_KG}
              max={WEIGHT_MAX_KG}
              placeholder={t('bodyWeight.plan.targetPlaceholder')}
              className="pr-10"
              {...form.register('target_weight_kg')}
            />
            <span
              aria-hidden="true"
              className="pointer-events-none absolute inset-y-0 right-3 flex items-center text-sm text-muted-foreground"
            >
              kg
            </span>
          </div>
          <p className="text-xs text-muted-foreground">{t('bodyWeight.plan.targetHint')}</p>
          {form.formState.errors.target_weight_kg ? (
            <p role="alert" className="text-sm text-destructive">
              {form.formState.errors.target_weight_kg.message}
            </p>
          ) : null}
        </div>

        <div className="space-y-1.5">
          <Label id="plan-frequency-label">{t('bodyWeight.plan.frequencyLabel')}</Label>
          {/* Liste verticale (radio sémantique) : les cinq fréquences d'un coup
              d'œil, sans wrapping ni hauteur de pilules à composer. */}
          <RadioGroup
            aria-labelledby="plan-frequency-label"
            value={frequency}
            onValueChange={(value) =>
              form.setValue('frequency', value as WeightFrequency, { shouldDirty: true })
            }
            className="gap-0 overflow-hidden rounded-lg border border-border"
          >
            {FREQUENCIES.map((value, index) => (
              <div
                key={value}
                className={cn(
                  'flex items-center gap-3 px-3 py-2.5 transition-colors duration-(--duration-fast)',
                  index > 0 && 'border-t border-border',
                  'has-[[data-state=checked]]:bg-muted/60',
                )}
              >
                <RadioGroupItem value={value} id={`plan-frequency-${value}`} />
                <label
                  htmlFor={`plan-frequency-${value}`}
                  className="flex-1 cursor-pointer text-sm"
                >
                  {t(`bodyWeight.plan.frequencies.${value}`)}
                </label>
              </div>
            ))}
          </RadioGroup>
        </div>

        {frequency === 'custom' ? (
          <div className="space-y-1.5">
            <Label htmlFor="plan-interval">{t('bodyWeight.plan.intervalLabel')}</Label>
            <div className="relative">
              <Input
                id="plan-interval"
                type="number"
                inputMode="numeric"
                step="1"
                min={INTERVAL_MIN_DAYS}
                max={INTERVAL_MAX_DAYS}
                className="pr-16"
                {...form.register('custom_interval_days')}
              />
              <span
                aria-hidden="true"
                className="pointer-events-none absolute inset-y-0 right-3 flex items-center text-sm text-muted-foreground"
              >
                {t('bodyWeight.plan.intervalUnit')}
              </span>
            </div>
            {form.formState.errors.custom_interval_days ? (
              <p role="alert" className="text-sm text-destructive">
                {form.formState.errors.custom_interval_days.message}
              </p>
            ) : null}
          </div>
        ) : null}

        <div className="flex items-center justify-between gap-4 rounded-lg border px-3 py-2.5">
          <div className="min-w-0">
            <Label htmlFor="plan-reminders" className="text-sm font-medium">
              {t('bodyWeight.plan.remindersLabel')}
            </Label>
            <p className="text-xs text-muted-foreground">{t('bodyWeight.plan.remindersHint')}</p>
          </div>
          <Switch
            id="plan-reminders"
            checked={form.watch('reminders_enabled')}
            onCheckedChange={(checked) => form.setValue('reminders_enabled', checked)}
          />
        </div>

        <DialogFooter>
          <Button
            type="button"
            variant="ghost"
            onClick={() => handleOpenChange(false)}
            disabled={updatePlan.isPending}
          >
            {t('common.close')}
          </Button>
          <Button type="submit" disabled={updatePlan.isPending}>
            {updatePlan.isPending ? t('bodyWeight.plan.saving') : t('bodyWeight.plan.save')}
          </Button>
        </DialogFooter>
      </form>
    </>
  )
}
