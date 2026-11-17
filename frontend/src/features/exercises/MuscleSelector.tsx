import { useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'

import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Input } from '@/components/ui/input'
import { Skeleton } from '@/components/ui/skeleton'

import type { ExerciseMuscleRole } from './exerciseApi'
import type { Muscle, MuscleGroup } from './muscleApi'
import { useMuscleCatalog } from './useMuscleCatalog'

export interface MuscleSelectorProps {
  /** ID des muscles sélectionnés (dans l'ordre de sélection). */
  value: string[]
  onChange: (muscleIds: string[]) => void
  /** Affiche un sélecteur de rôle pour chaque muscle coché (formulaires d'exercice). */
  withRoles?: boolean
  /** Rôle par muscle sélectionné (avec `withRoles`). */
  roles?: Record<string, ExerciseMuscleRole>
  onRoleChange?: (muscleId: string, role: ExerciseMuscleRole) => void
}

/** Recherche normalisée : minuscules sans accents, pour comparer nom/latin/code. */
function normalize(value: string): string {
  return value
    .toLowerCase()
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
}

/**
 * Sélecteur de muscles réutilisable (F08) : recherche texte et liste groupée
 * par groupe musculaire, alimentée par le catalogue (`/api/v1/muscles/`).
 * Composant contrôlé ; les rôles sont optionnels (exercices) — le même
 * composant servira aux placements en F09 sans rôles.
 */
export function MuscleSelector({
  value,
  onChange,
  withRoles = false,
  roles = {},
  onRoleChange,
}: MuscleSelectorProps) {
  const { t } = useTranslation()
  const { data: catalog, isPending, isError, refetch } = useMuscleCatalog()

  const [search, setSearch] = useState('')

  /** Groupes → muscles filtrés (nom, latin, code ou nom du groupe). */
  const grouped = useMemo(() => {
    if (!catalog) return []
    const query = normalize(search.trim())
    const matches = (muscle: Muscle, group: MuscleGroup | undefined) =>
      query === '' ||
      normalize(muscle.name).includes(query) ||
      (muscle.latin_name !== null && normalize(muscle.latin_name).includes(query)) ||
      normalize(muscle.code).includes(query) ||
      (group !== undefined && normalize(group.name).includes(query))
    return catalog.groups
      .map((group) => ({
        group,
        muscles: catalog.muscles.filter(
          (muscle) => muscle.muscle_group.id === group.id && matches(muscle, group),
        ),
      }))
      .filter((entry) => entry.muscles.length > 0)
  }, [catalog, search])

  const toggle = (muscleId: string) => {
    onChange(
      value.includes(muscleId) ? value.filter((id) => id !== muscleId) : [...value, muscleId],
    )
  }

  if (isPending) {
    return (
      <div className="space-y-2" aria-busy>
        <Skeleton className="h-9 w-full" />
        <Skeleton className="h-32 w-full" />
      </div>
    )
  }

  if (isError) {
    return (
      <div role="alert" className="flex flex-col items-center gap-2 py-6 text-center">
        <p className="text-sm text-muted-foreground">{t('errorState.defaultMessage')}</p>
        <Button variant="secondary" size="sm" onClick={() => void refetch()}>
          {t('common.retry')}
        </Button>
      </div>
    )
  }

  return (
    <div className="space-y-3">
      <Input
        id="muscle-selector-search"
        type="search"
        value={search}
        onChange={(event) => setSearch(event.target.value)}
        placeholder={t('exercises.muscleSelector.searchPlaceholder')}
        aria-label={t('exercises.muscleSelector.searchLabel')}
      />
      {grouped.length === 0 ? (
        <p className="py-6 text-center text-sm text-muted-foreground">
          {t('exercises.muscleSelector.noMatch')}
        </p>
      ) : (
        <div
          className="max-h-64 overflow-y-auto rounded-xl border border-border/60"
          role="group"
          aria-label={t('exercises.muscleSelector.groupLabel')}
        >
          {grouped.map(({ group, muscles }) => (
            <section key={group.id} className="border-b border-border/60 last:border-0">
              <h4 className="sticky top-0 bg-muted/80 px-3 py-1.5 text-xs font-medium uppercase tracking-wide text-muted-foreground backdrop-blur">
                {group.name}
              </h4>
              <ul>
                {muscles.map((muscle) => {
                  const checked = value.includes(muscle.id)
                  return (
                    <li key={muscle.id} className="border-t border-border/40 first:border-0">
                      <label className="flex cursor-pointer items-center gap-3 px-3 py-2 transition-colors hover:bg-muted/50">
                        <Checkbox
                          checked={checked}
                          onCheckedChange={() => toggle(muscle.id)}
                          aria-label={muscle.name}
                        />
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-sm">{muscle.name}</span>
                          {muscle.latin_name ? (
                            <span className="block truncate text-xs italic text-muted-foreground">
                              {muscle.latin_name}
                            </span>
                          ) : null}
                        </span>
                        {withRoles && checked ? (
                          <select
                            value={roles[muscle.id] ?? 'primary'}
                            onChange={(event) =>
                              onRoleChange?.(muscle.id, event.target.value as ExerciseMuscleRole)
                            }
                            aria-label={t('exercises.muscleSelector.roleLabel', {
                              muscle: muscle.name,
                            })}
                            className="h-8 rounded-lg border border-border bg-transparent px-2 text-xs focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-ring"
                          >
                            <option value="primary">{t('exercises.roles.primary')}</option>
                            <option value="secondary">{t('exercises.roles.secondary')}</option>
                            <option value="stabilizer">{t('exercises.roles.stabilizer')}</option>
                          </select>
                        ) : null}
                      </label>
                    </li>
                  )
                })}
              </ul>
            </section>
          ))}
        </div>
      )}
    </div>
  )
}
