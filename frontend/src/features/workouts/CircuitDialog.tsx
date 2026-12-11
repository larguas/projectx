import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'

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
import { SegmentedControl } from '@/components/ui/segmented-control'

import { parseNullableNumber } from './workoutFormat'

import type { CircuitMode } from './workoutApi'

/**
 * Dialogue de configuration d'un circuit openGym (F08) : mode (Circuit /
 * EMOM / AMRAP) puis les champs PROPRES au mode — tours + repos entre
 * stations / entre tours (« circuit »), marque de temps + minutes (« emom »),
 * temps imparti (« amrap »). Plages identiques au contrat backend (les
 * `LIMITS` d'openGym) : la validation locale évite un 400 au saving, le
 * backend reste l'autorité.
 *
 * Deux variantes : « create » (regroupe les lignes sélectionnées du
 * constructeur) et « edit » (redresse la configuration d'un groupe existant —
 * la config est recopiée sur TOUS les membres, comme le `sgCircuit`
 * d'openGym).
 */

/** Brouillon du dialogue : tous les champs, quel que soit le mode actif. */
export interface CircuitConfigDraft {
  mode: CircuitMode
  rounds: number | null
  gap: number | null
  rest: number | null
  every: number | null
  count: number | null
  cap: number | null
}

/** Défauts d'un nouveau circuit : 3 tours, enchaînement (gap 0), repos 90 s. */
export const DEFAULT_CIRCUIT_CONFIG: CircuitConfigDraft = {
  mode: 'circuit',
  rounds: 3,
  gap: 0,
  rest: 90,
  every: null,
  count: null,
  cap: null,
}

/** Entier dans la plage [min, max] (champs requis des modes horlogés). */
function isInt(value: number | null, min: number, max: number): boolean {
  return value !== null && Number.isInteger(value) && value >= min && value <= max
}

/**
 * Configuration NETTE : seuls les champs du mode actif sont conservés (le
 * backend refuse les champs d'un autre mode — « n'accepte pas » par mode).
 */
function cleanDraft(draft: CircuitConfigDraft): CircuitConfigDraft {
  if (draft.mode === 'circuit') return { ...draft, every: null, count: null, cap: null }
  if (draft.mode === 'emom') return { ...draft, rounds: null, gap: null, rest: null, cap: null }
  return { ...draft, rounds: null, gap: null, rest: null, every: null, count: null }
}

export interface CircuitDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  /** « create » : regroupe les lignes sélectionnées ; « edit » : reconfigure un groupe. */
  variant: 'create' | 'edit'
  /** Valeurs initiales (édition : configuration courante du groupe). */
  initial: CircuitConfigDraft
  onSubmit: (config: CircuitConfigDraft) => void
}

export function CircuitDialog({
  open,
  onOpenChange,
  variant,
  initial,
  onSubmit,
}: CircuitDialogProps) {
  const { t } = useTranslation()
  const [draft, setDraft] = useState<CircuitConfigDraft>(initial)
  const [error, setError] = useState<string | null>(null)

  // Réinitialisation à chaque ouverture (les valeurs viennent du groupe en édition,
  // des défauts en création) — le brouillon n'est pas partagé entre les
  // ouvertures successives.
  useEffect(() => {
    if (open) {
      setDraft(initial)
      setError(null)
    }
  }, [open, initial])

  const patch = (changes: Partial<CircuitConfigDraft>) =>
    setDraft((current) => ({ ...current, ...changes }))

  /** Validation locale des plages du contrat (même ordre que le backend). */
  const validateDraft = (current: CircuitConfigDraft): string | null => {
    if (current.mode === 'circuit') {
      if (!isInt(current.rounds, 1, 50)) return t('workouts.builder.circuit.invalidRounds')
      if (current.gap !== null && !isInt(current.gap, 0, 300)) {
        return t('workouts.builder.circuit.invalidGap')
      }
      if (current.rest !== null && !isInt(current.rest, 0, 600)) {
        return t('workouts.builder.circuit.invalidRest')
      }
      return null
    }
    if (current.mode === 'emom') {
      if (!isInt(current.every, 10, 600)) return t('workouts.builder.circuit.invalidEvery')
      if (!isInt(current.count, 1, 99)) return t('workouts.builder.circuit.invalidCount')
      return null
    }
    if (!isInt(current.cap, 60, 3600)) return t('workouts.builder.circuit.invalidCap')
    return null
  }

  const submit = () => {
    const validationError = validateDraft(draft)
    if (validationError) {
      setError(validationError)
      return
    }
    onSubmit(cleanDraft(draft))
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>
            {variant === 'create'
              ? t('workouts.builder.circuit.dialogCreateTitle')
              : t('workouts.builder.circuit.dialogEditTitle')}
          </DialogTitle>
          <DialogDescription>
            {variant === 'create'
              ? t('workouts.builder.circuit.dialogCreateDescription')
              : t('workouts.builder.circuit.dialogEditDescription')}
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          <div className="space-y-1.5">
            <span className="text-sm font-medium">{t('workouts.builder.circuit.modeLabel')}</span>
            <SegmentedControl
              value={draft.mode}
              onValueChange={(mode) => patch({ mode })}
              options={[
                { value: 'circuit' as CircuitMode, label: t('workouts.circuit.mode.circuit') },
                { value: 'emom' as CircuitMode, label: t('workouts.circuit.mode.emom') },
                { value: 'amrap' as CircuitMode, label: t('workouts.circuit.mode.amrap') },
              ]}
              aria-label={t('workouts.builder.circuit.modeLabel')}
            />
          </div>

          {draft.mode === 'circuit' ? (
            <div className="grid gap-4 sm:grid-cols-3">
              <div className="space-y-1.5">
                <Label htmlFor="circuit-rounds">{t('workouts.builder.circuit.rounds')}</Label>
                <Input
                  id="circuit-rounds"
                  type="number"
                  min={1}
                  max={50}
                  value={draft.rounds ?? ''}
                  onChange={(event) => patch({ rounds: parseNullableNumber(event.target.value) })}
                  className="text-center"
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="circuit-gap">{t('workouts.builder.circuit.betweenStations')}</Label>
                <Input
                  id="circuit-gap"
                  type="number"
                  min={0}
                  max={300}
                  value={draft.gap ?? ''}
                  onChange={(event) => patch({ gap: parseNullableNumber(event.target.value) })}
                  className="text-center"
                />
                <p className="text-xs text-muted-foreground">
                  {t('workouts.builder.circuit.chainedHint')}
                </p>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="circuit-rest">{t('workouts.builder.circuit.betweenRounds')}</Label>
                <Input
                  id="circuit-rest"
                  type="number"
                  min={0}
                  max={600}
                  value={draft.rest ?? ''}
                  onChange={(event) => patch({ rest: parseNullableNumber(event.target.value) })}
                  className="text-center"
                />
              </div>
            </div>
          ) : null}

          {draft.mode === 'emom' ? (
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="circuit-every">{t('workouts.builder.circuit.every')}</Label>
                <Input
                  id="circuit-every"
                  type="number"
                  min={10}
                  max={600}
                  value={draft.every ?? ''}
                  onChange={(event) => patch({ every: parseNullableNumber(event.target.value) })}
                  className="text-center"
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="circuit-count">{t('workouts.builder.circuit.count')}</Label>
                <Input
                  id="circuit-count"
                  type="number"
                  min={1}
                  max={99}
                  value={draft.count ?? ''}
                  onChange={(event) => patch({ count: parseNullableNumber(event.target.value) })}
                  className="text-center"
                />
              </div>
            </div>
          ) : null}

          {draft.mode === 'amrap' ? (
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="circuit-cap">{t('workouts.builder.circuit.cap')}</Label>
                <Input
                  id="circuit-cap"
                  type="number"
                  min={60}
                  max={3600}
                  value={draft.cap ?? ''}
                  onChange={(event) => patch({ cap: parseNullableNumber(event.target.value) })}
                  className="text-center"
                />
              </div>
            </div>
          ) : null}

          {error ? (
            <p
              role="alert"
              className="rounded-lg border border-destructive/30 bg-destructive/10 px-3 py-2 text-sm text-destructive"
            >
              {error}
            </p>
          ) : null}
        </div>

        <DialogFooter>
          <Button variant="ghost" onClick={() => onOpenChange(false)}>
            {t('workouts.cancel')}
          </Button>
          <Button onClick={submit}>
            {variant === 'create'
              ? t('workouts.builder.circuit.confirmCreate')
              : t('workouts.builder.save')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
