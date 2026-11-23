/**
 * F14 — Sélecteur de séances A/B pour la comparaison.
 *
 * Options issues des séances terminées de l'athlète consulté (liste compacte,
 * plus récentes d'abord). Le choix est de l'état URL du panneau : le composant
 * reste présentatif et re-lisible dans les tests.
 */

import { useTranslation } from 'react-i18next'

import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'

import type { ComparisonSessionOption } from '../hooks'

interface SessionPickerProps {
  options: readonly ComparisonSessionOption[]
  sessionA: string | null
  sessionB: string | null
  onSessionAChange: (id: string) => void
  onSessionBChange: (id: string) => void
}

/** Colonne d'un sélecteur de séance : libellé au-dessus, select pleine largeur. */
function SessionSelect({
  id,
  label,
  value,
  options,
  placeholder,
  onValueChange,
}: {
  id: string
  label: string
  value: string | null
  options: readonly ComparisonSessionOption[]
  placeholder: string
  onValueChange: (id: string) => void
}) {
  return (
    <div className="flex min-w-40 flex-1 flex-col gap-1">
      <span id={`comparison-select-${id}`} className="text-xs text-muted-foreground">
        {label}
      </span>
      <Select value={value ?? undefined} onValueChange={onValueChange}>
        <SelectTrigger aria-labelledby={`comparison-select-${id}`} className="h-9 w-full">
          <SelectValue placeholder={placeholder} />
        </SelectTrigger>
        <SelectContent>
          {options.map((option) => (
            <SelectItem key={option.id} value={option.id}>
              {option.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  )
}

/** Choix des deux séances comparées + rappel « même exercice conseillé ». */
export function SessionPicker({
  options,
  sessionA,
  sessionB,
  onSessionAChange,
  onSessionBChange,
}: SessionPickerProps) {
  const { t } = useTranslation()

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-col gap-3 sm:flex-row">
        <SessionSelect
          id="session-a"
          label={t('comparison.compare.sessionA')}
          value={sessionA}
          options={options}
          placeholder={t('comparison.compare.pickSession')}
          onValueChange={onSessionAChange}
        />
        <SessionSelect
          id="session-b"
          label={t('comparison.compare.sessionB')}
          value={sessionB}
          options={options}
          placeholder={t('comparison.compare.pickSession')}
          onValueChange={onSessionBChange}
        />
      </div>
      <p className="text-xs text-muted-foreground">{t('comparison.compare.sameExerciseHint')}</p>
    </div>
  )
}
