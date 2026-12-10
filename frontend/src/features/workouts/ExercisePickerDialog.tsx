import { keepPreviousData, useInfiniteQuery, useQuery } from '@tanstack/react-query'
import { useEffect, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'

import { queryKeys } from '@/api/queryKeys'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { Skeleton } from '@/components/ui/skeleton'
import { ExerciseThumbnail } from '@/features/exercises/ExerciseThumbnail'
import { listExerciseFacets, listExercises, type Exercise } from '@/features/exercises/exerciseApi'
import { cn } from '@/lib/utils'

/** Anti-rebond de la recherche serveur (même convention que le picker photo). */
const SEARCH_DEBOUNCE_MS = 300
/** La taxonomie des facettes change rarement : cache long (contrat §4.3). */
const FACETS_STALE_TIME_MS = 60 * 60 * 1000
/** Valeur interne du filtre « Toutes » (jamais transmise au backend). */
const ALL = '__all__'

/** Anti-rebond : ne transmet la valeur au backend qu'après `delayMs` de silence. */
function useDebouncedValue<T>(value: T, delayMs: number): T {
  const [debounced, setDebounced] = useState(value)
  useEffect(() => {
    const id = window.setTimeout(() => setDebounced(value), delayMs)
    return () => window.clearTimeout(id)
  }, [value, delayMs])
  return debounced
}

interface ExercisePickerDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  /** Exercices déjà dans le plan : leurs lignes sont désactivées (« déjà ajouté »). */
  addedExerciseIds: readonly string[]
  /** Sélection (clic ou Entrée) : émet l'exercice choisi, le dialogue se ferme. */
  onSelect: (exercise: Exercise) => void
}

/**
 * Picker d'exercices du constructeur d'entraînement (F08, prescription
 * openGym) : recherche serveur (`?search=`, anti-rebond 300 ms), filtres
 * zone corporelle / équipement / catégorie alimentés par les facettes backend,
 * liste paginée côté serveur (« Charger plus » accumule les pages, le total
 * est affiché). Chaque résultat affiche le média de l'exercice (animation en
 * boucle ou photo — `ExerciseThumbnail`). La sélection ajoute la ligne au plan
 * avec les défauts openGym (gérés par l'appelant) et ferme le dialogue.
 */
export function ExercisePickerDialog({
  open,
  onOpenChange,
  addedExerciseIds,
  onSelect,
}: ExercisePickerDialogProps) {
  const { t } = useTranslation()
  const [searchInput, setSearchInput] = useState('')
  const [bodyPart, setBodyPart] = useState(ALL)
  const [equipment, setEquipment] = useState(ALL)
  const [category, setCategory] = useState(ALL)

  // Réouverture : recherche et filtres remis à zéro (état prévisible à chaque ajout).
  useEffect(() => {
    if (open) {
      setSearchInput('')
      setBodyPart(ALL)
      setEquipment(ALL)
      setCategory(ALL)
    }
  }, [open])

  const debouncedSearch = useDebouncedValue(searchInput, SEARCH_DEBOUNCE_MS)
  const search = debouncedSearch.trim() || undefined

  // Filtres transmis au backend et à la clé de requête (stables en JSON).
  const filters = useMemo(
    () => ({
      search,
      body_part: bodyPart === ALL ? undefined : bodyPart,
      equipment: equipment === ALL ? undefined : equipment,
      category: category === ALL ? undefined : category,
      // Le picker ne propose que des exercices non archivés (contrat §4.1).
      is_archived: false as const,
    }),
    [search, bodyPart, equipment, category],
  )

  // Facettes (taxonomie partagée) : options des trois filtres.
  const { data: facets } = useQuery({
    queryKey: queryKeys.exercises.facets(),
    queryFn: listExerciseFacets,
    staleTime: FACETS_STALE_TIME_MS,
    enabled: open,
  })

  // Liste paginée côté serveur : « Charger plus » accumule les pages (page+1).
  const {
    data: pages,
    isPending,
    isError,
    refetch,
    fetchNextPage,
    hasNextPage,
    isFetchingNextPage,
  } = useInfiniteQuery({
    queryKey: queryKeys.exercises.search(filters),
    queryFn: ({ pageParam }) => listExercises(pageParam, filters),
    initialPageParam: 1,
    getNextPageParam: (lastPage, _allPages, lastPageParam) =>
      lastPage.next === null ? undefined : lastPageParam + 1,
    enabled: open,
    // Pendant le changement de filtre/recherche, la liste précédente reste
    // affichée (pas de saut visuel) jusqu'à la nouvelle réponse.
    placeholderData: keepPreviousData,
  })

  const results = pages?.pages.flatMap((page) => page.results) ?? []
  const total = pages?.pages[0]?.count ?? 0

  const select = (exercise: Exercise) => {
    onSelect(exercise)
    onOpenChange(false)
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>{t('workouts.picker.title')}</DialogTitle>
          <DialogDescription>{t('workouts.picker.description')}</DialogDescription>
        </DialogHeader>

        <div className="space-y-3">
          {/* Recherche côté serveur (anti-rebond 300 ms). */}
          <div className="space-y-1.5">
            <label htmlFor="exercise-picker-search" className="text-sm font-medium">
              {t('workouts.picker.searchLabel')}
            </label>
            <Input
              id="exercise-picker-search"
              type="search"
              value={searchInput}
              onChange={(event) => setSearchInput(event.target.value)}
              placeholder={t('workouts.picker.searchPlaceholder')}
            />
          </div>

          {/* Filtres taxonomie : options issues des facettes backend. */}
          <div className="grid gap-2 sm:grid-cols-3">
            <Select value={bodyPart} onValueChange={setBodyPart}>
              <SelectTrigger aria-label={t('workouts.picker.bodyPartLabel')}>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={ALL}>{t('workouts.picker.allBodyParts')}</SelectItem>
                {(facets?.body_parts ?? []).map((value) => (
                  <SelectItem key={value} value={value}>
                    {value}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Select value={equipment} onValueChange={setEquipment}>
              <SelectTrigger aria-label={t('workouts.picker.equipmentLabel')}>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={ALL}>{t('workouts.picker.allEquipment')}</SelectItem>
                {(facets?.equipment ?? []).map((value) => (
                  <SelectItem key={value} value={value}>
                    {value}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Select value={category} onValueChange={setCategory}>
              <SelectTrigger aria-label={t('workouts.picker.categoryLabel')}>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={ALL}>{t('workouts.picker.allCategories')}</SelectItem>
                {(facets?.categories ?? []).map((value) => (
                  <SelectItem key={value} value={value}>
                    {value}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          {/* Total (état de chargement pendant la première page). */}
          <p className="text-sm text-muted-foreground" aria-live="polite">
            {isPending
              ? t('workouts.picker.loading')
              : t('workouts.picker.resultsCount', { count: total })}
          </p>

          {/* Résultats paginés. */}
          <div
            data-testid="exercise-picker-results"
            aria-busy={isPending || isFetchingNextPage}
            className="max-h-[45dvh] space-y-1.5 overflow-y-auto overscroll-contain pr-1"
          >
            {isError ? (
              <div role="alert" className="flex flex-col items-center gap-3 py-8 text-center">
                <p className="text-sm font-medium">{t('workouts.picker.error')}</p>
                <Button variant="secondary" size="sm" onClick={() => void refetch()}>
                  {t('common.retry')}
                </Button>
              </div>
            ) : isPending ? (
              <div className="space-y-1.5">
                {[0, 1, 2, 3].map((row) => (
                  <Skeleton key={row} className="h-12 w-full rounded-xl" />
                ))}
              </div>
            ) : results.length === 0 ? (
              <p className="py-8 text-center text-sm text-muted-foreground">
                {t('workouts.picker.empty')}
              </p>
            ) : (
              <ul aria-label={t('workouts.picker.title')} className="space-y-1.5">
                {results.map((exercise) => {
                  const alreadyAdded = addedExerciseIds.includes(exercise.id)
                  return (
                    <li key={exercise.id}>
                      <button
                        type="button"
                        disabled={alreadyAdded}
                        onClick={() => select(exercise)}
                        className={cn(
                          'flex w-full items-center gap-2 rounded-xl border border-border/60 bg-card px-3 py-2.5 text-left',
                          'transition-colors duration-(--duration-fast)',
                          'hover:bg-accent/60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring',
                          'disabled:cursor-not-allowed disabled:opacity-60 disabled:hover:bg-card',
                        )}
                      >
                        {/* Média de l'exercice : boucle d'animation si présente
                            (pause hors écran, `prefers-reduced-motion` respecté
                            — composants F08 réutilisés tels quels), photo sinon,
                            placeholder neutre quand l'exercice n'a aucun média. */}
                        <ExerciseThumbnail
                          animationUrl={exercise.animation_url}
                          imageUrl={exercise.image_url}
                          name={exercise.name}
                          className="size-10"
                        />
                        <span className="min-w-0 flex-1 truncate text-sm font-medium">
                          {exercise.name}
                        </span>
                        {exercise.movement_type ? (
                          <Badge variant="secondary" className="shrink-0">
                            {t(`exercises.movementTypes.${exercise.movement_type}`)}
                          </Badge>
                        ) : null}
                        {exercise.equipment ? (
                          <Badge variant="outline" className="hidden shrink-0 sm:inline-flex">
                            {exercise.equipment}
                          </Badge>
                        ) : null}
                        {exercise.body_part ? (
                          <Badge variant="outline" className="hidden shrink-0 sm:inline-flex">
                            {exercise.body_part}
                          </Badge>
                        ) : null}
                        {alreadyAdded ? (
                          <Badge variant="secondary" className="shrink-0">
                            {t('workouts.builder.alreadyAdded')}
                          </Badge>
                        ) : null}
                      </button>
                    </li>
                  )
                })}
              </ul>
            )}
          </div>

          {/* Accumulation des pages serveur. */}
          {hasNextPage && !isError ? (
            <Button
              variant="secondary"
              className="w-full"
              onClick={() => void fetchNextPage()}
              disabled={isFetchingNextPage}
            >
              {isFetchingNextPage
                ? t('workouts.picker.loadingMore')
                : t('workouts.picker.loadMore')}
            </Button>
          ) : null}
        </div>
      </DialogContent>
    </Dialog>
  )
}
