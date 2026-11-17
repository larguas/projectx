import { useTranslation } from 'react-i18next'

import {
  Select,
  SelectContent,
  SelectItem,
  SelectLabel,
  SelectGroup,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { Skeleton } from '@/components/ui/skeleton'
import { Button } from '@/components/ui/button'

import { useMuscleCatalog } from '@/features/exercises/useMuscleCatalog'

const NONE = 'none'

export interface MuscleSelectProps {
  /** ID du muscle sélectionné, ou `''` pour aucun. */
  value: string
  onChange: (muscleId: string) => void
  id?: string
  disabled?: boolean
}

/**
 * Sélecteur de muscle unique (F09) : un canal d'un setup référence TOUJOURS un
 * muscle du catalogue (`exercises.Muscle`), jamais un groupe. Liste groupée par
 * groupe musculaire, alimentée par le catalogue partagé avec F08.
 */
export function MuscleSelect({ value, onChange, id, disabled }: MuscleSelectProps) {
  const { t } = useTranslation()
  const { data: catalog, isPending, isError, refetch } = useMuscleCatalog()

  if (isPending) return <Skeleton className="h-9 w-full" />

  if (isError) {
    return (
      <div role="alert" className="flex items-center gap-2 py-1 text-sm text-muted-foreground">
        <span>{t('errorState.defaultMessage')}</span>
        <Button variant="ghost" size="sm" onClick={() => void refetch()}>
          {t('common.retry')}
        </Button>
      </div>
    )
  }

  return (
    <Select
      value={value || NONE}
      onValueChange={(next) => onChange(next === NONE ? '' : next)}
      disabled={disabled}
    >
      <SelectTrigger id={id} className="w-full">
        <SelectValue placeholder={t('setups.form.musclePlaceholder')} />
      </SelectTrigger>
      <SelectContent>
        {catalog!.groups.map((group) => {
          const muscles = catalog!.muscles.filter((m) => m.muscle_group.id === group.id)
          if (muscles.length === 0) return null
          return (
            <SelectGroup key={group.id}>
              <SelectLabel>{group.name}</SelectLabel>
              {muscles.map((muscle) => (
                <SelectItem key={muscle.id} value={muscle.id}>
                  {muscle.name}
                </SelectItem>
              ))}
            </SelectGroup>
          )
        })}
      </SelectContent>
    </Select>
  )
}
