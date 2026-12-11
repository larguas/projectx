import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'

import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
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
 * EMOM / AMRAP) puis les champs PROPRES au mode — tours + repos entre tours
 * (« circuit »), marque de temps + minutes (« emom »), temps imparti (« amrap »).
 * Plages identiques au contrat backend (les `LIMITS` d'openGym) : la
 * validation locale évite un 400 au saving, le backend reste l'autorité.
 *
 * Pas de champ « repos entre exercices » : un circuit S'ENCHAÎNE (gap forcé
 * à 0 au saving), la pause se règle entre les tours.
 *
 * Deux variantes : « create » (le bouton « Créer un circuit » du constructeur
 * ouvre le dialogue avec la liste des exercices du plan TOUTE cochée par
 * défaut — décocher un exercice l'exclut du circuit) et « edit » (redresse la
 * configuration d'un groupe existant — la config est recopiée sur TOUS les
 * membres, comme le `sgCircuit` d'openGym ; la liste est masquée, les membres
 * du groupe sont figés).
 */

/** Exercice du plan proposé dans la liste d'inclusion (variante création). */
export interface CircuitMemberOption {
  key: string
  name: string
}

/** Brouillon du dialogue : tous les champs, quel que soit le mode actif. */
export interface CircuitConfigDraft {
  mode: CircuitMode
  rounds: number | null
  /**
   * Repos ENTRE stations : NON édité dans le dialogue (un circuit s'enchaîne)
   * — forcé à 0 au saving en mode circuit, remis à `null` dans les autres
   * modes (le contrat backend n'accepte pas le champ hors mode).
   */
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
  // Mode circuit : gap FORCÉ à 0 — l'enchaînement entre stations est la
  // définition même du circuit (la pause se règle entre les tours).
  if (draft.mode === 'circuit') {
    return { ...draft, every: null, count: null, cap: null, gap: 0 }
  }
  if (draft.mode === 'emom') return { ...draft, rounds: null, gap: null, rest: null, cap: null }
  return { ...draft, rounds: null, gap: null, rest: null, every: null, count: null }
}

export interface CircuitDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  /** « create » : regroupe les exercices cochés ; « edit » : reconfigure un groupe. */
  variant: 'create' | 'edit'
  /** Valeurs initiales (édition : configuration courante du groupe). */
  initial: CircuitConfigDraft
  /**
   * Exercices du plan (variante création) : liste d'inclusion TOUTE cochée par
   * défaut — l'ouverture fige le snapshot, les décoches sont locales au
   * dialogue. Masquée en édition (membres du groupe figés).
   */
  members: ReadonlyArray<CircuitMemberOption>
  onSubmit: (config: CircuitConfigDraft, keys: string[]) => void
}

export function CircuitDialog({
  open,
  onOpenChange,
  variant,
  initial,
  members,
  onSubmit,
}: CircuitDialogProps) {
  const { t } = useTranslation()
  const [draft, setDraft] = useState<CircuitConfigDraft>(initial)
  const [error, setError] = useState<string | null>(null)
  // Inclusion des exercices (création) : TOUS cochés à l'ouverture, décocher
  // pour exclure — le défaut « tout le plan » évite un geste de sélection.
  const [checked, setChecked] = useState<ReadonlySet<string>>(new Set())

  // Réinitialisation à chaque ouverture (les valeurs viennent du groupe en édition,
  // des défauts en création) — le brouillon n'est pas partagé entre les
  // ouvertures successives.
  useEffect(() => {
    if (open) {
      setDraft(initial)
      setError(null)
      setChecked(new Set(members.map((member) => member.key)))
    }
    // `members` est un snapshot figé à l'ouverture (côté constructeur) : pas
    // de changement d'identité entre les rendus, pas de réinitialisation parasite.
  }, [open, initial, members])

  const patch = (changes: Partial<CircuitConfigDraft>) =>
    setDraft((current) => ({ ...current, ...changes }))

  /** Validation locale des plages du contrat (même ordre que le backend). */
  const validateDraft = (current: CircuitConfigDraft): string | null => {
    if (current.mode === 'circuit') {
      if (!isInt(current.rounds, 1, 50)) return t('workouts.builder.circuit.invalidRounds')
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

  /** Bascule l'inclusion d'un exercice (liste de la variante création). */
  const toggleMember = (key: string, included: boolean) =>
    setChecked((current) => {
      const next = new Set(current)
      if (included) next.add(key)
      else next.delete(key)
      return next
    })

  const submit = () => {
    // Création : la sélection doit former un bloc CONSÉCUTIF d'au moins 2
    // exercices (règle backend) — refusé ici, avant l'application au plan.
    let keys: string[] = []
    if (variant === 'create') {
      const indices = members
        .map((member, index) => (checked.has(member.key) ? index : -1))
        .filter((index) => index >= 0)
      const contiguous = indices.every((value, i) => i === 0 || value === indices[i - 1] + 1)
      if (indices.length < 2 || !contiguous) {
        setError(t('workouts.builder.circuit.nonContiguous'))
        return
      }
      keys = indices.map((index) => members[index].key)
    }
    const validationError = validateDraft(draft)
    if (validationError) {
      setError(validationError)
      return
    }
    onSubmit(cleanDraft(draft), keys)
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
          {/* Liste d'inclusion (création) : tous les exercices du plan cochés
              par défaut, décocher pour exclure ; la bulle d'information
              explique le geste. Masquée en édition (membres figés). */}
          {variant === 'create' ? (
            <div className="space-y-1.5">
              <span className="text-sm font-medium">
                {t('workouts.builder.circuit.membersTitle')}
              </span>
              <p className="text-xs text-muted-foreground">
                {t('workouts.builder.circuit.membersHint')}
              </p>
              <ul className="max-h-48 space-y-0.5 overflow-y-auto rounded-lg border border-border/60 bg-muted/20 p-1.5">
                {members.map((member, index) => (
                  <li key={member.key} className="flex items-center gap-2">
                    <span className="w-5 shrink-0 text-right text-xs tabular-nums text-muted-foreground">
                      {index + 1}
                    </span>
                    <label className="flex flex-1 cursor-pointer items-center gap-2 rounded-md px-1.5 py-1 text-sm hover:bg-muted/60">
                      <Checkbox
                        checked={checked.has(member.key)}
                        onCheckedChange={(value) => toggleMember(member.key, value === true)}
                        aria-label={t('workouts.builder.circuit.selectLine', {
                          exercise: member.name,
                        })}
                      />
                      <span className="truncate">{member.name}</span>
                    </label>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}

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
            // Pas de champ « repos entre exercices » : le gap est forcé à 0
            // (enchaînement) — cf. `cleanDraft`.
            <div className="grid gap-4 sm:grid-cols-2">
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
