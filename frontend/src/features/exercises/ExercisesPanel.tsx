import { useQuery, useQueryClient } from '@tanstack/react-query'
import {
  ChevronLeft,
  ChevronRight,
  ChevronsLeft,
  ChevronsRight,
  Dumbbell,
  Plus,
  Search,
  X,
} from 'lucide-react'
import { toast } from 'sonner'
import { useSearchParams } from 'react-router'
import { useTranslation } from 'react-i18next'
import { useState } from 'react'

import { ApiError } from '@/api/client'
import { queryKeys } from '@/api/queryKeys'
import { PageHeader } from '@/components/PageHeader'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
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
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { Skeleton } from '@/components/ui/skeleton'
import { useMediaQuery } from '@/hooks/useMediaQuery'

import {
  PAGE_SIZE,
  listExercises,
  updateExercise,
  deleteExercise,
  type Exercise,
  type ExerciseListFilters,
  type MovementType,
} from './exerciseApi'
import { ExerciseFormDialog } from './ExerciseFormDialog'
import { ExerciseThumbnail } from './ExerciseThumbnail'
import { useMuscleCatalog } from './useMuscleCatalog'

/** Noms des muscles d'un exercice (lecture directe : le backend renvoie `{id, muscle, role}`). */
function muscleNames(exercise: Exercise): string {
  return exercise.muscles.map((entry) => entry.muscle.name).join(', ')
}

/** Numéro de page et compte total, avec les flèches first/prev/next/last. */
function Paginator({
  page,
  pageCount,
  onFirst,
  onPrevious,
  onNext,
  onLast,
}: {
  page: number
  pageCount: number
  onFirst: () => void
  onPrevious: () => void
  onNext: () => void
  onLast: () => void
}) {
  const { t } = useTranslation()
  const atFirst = page <= 1
  const atLast = page >= pageCount
  return (
    <nav aria-label={t('dataTable.pagination')} className="flex items-center justify-between gap-2">
      <span className="text-sm text-muted-foreground" aria-live="polite">
        {t('exercises.pageInfo', { page, pageCount })}
      </span>
      <div className="flex items-center gap-1">
        <Button
          variant="ghost"
          size="sm"
          disabled={atFirst}
          onClick={onFirst}
          aria-label={t('exercises.firstPage')}
        >
          <ChevronsLeft className="size-4" aria-hidden />
          <span className="sr-only">{t('exercises.firstPage')}</span>
        </Button>
        <Button variant="secondary" size="sm" disabled={atFirst} onClick={onPrevious}>
          <ChevronLeft className="size-4" aria-hidden />
          {t('dataTable.previous')}
        </Button>
        <Button variant="secondary" size="sm" disabled={atLast} onClick={onNext}>
          {t('dataTable.next')}
          <ChevronRight className="size-4" aria-hidden />
        </Button>
        <Button
          variant="ghost"
          size="sm"
          disabled={atLast}
          onClick={onLast}
          aria-label={t('exercises.lastPage')}
        >
          <ChevronsRight className="size-4" aria-hidden />
          <span className="sr-only">{t('exercises.lastPage')}</span>
        </Button>
      </div>
    </nav>
  )
}

/** Valeur du filtre « tous » (le Select shadcn n'accepte pas de valeur vide). */
const ALL = 'all'
const MOVEMENT_TYPES: readonly MovementType[] = ['compound', 'isolation', 'isometric']

/** Badge global/personnel d'un exercice. */
function ScopeBadge({ isGlobal }: { isGlobal: boolean }) {
  const { t } = useTranslation()
  return (
    <Badge variant={isGlobal ? 'secondary' : 'outline'}>
      {isGlobal ? t('exercises.scope.global') : t('exercises.scope.personal')}
    </Badge>
  )
}

/**
 * Bibliothèque d'exercices (F08) : recherche et filtres synchronisés avec l'URL
 * (muscle, groupe musculaire, global/personnel, type de mouvement, archivés),
 * pagination backend. Détail des muscles en dialogue (nom + rôle, lus tels que
 * renvoyés par le backend), création/édition via `ExerciseFormDialog`,
 * archivage et suppression confirmés. Les exercices globaux sont en lecture
 * seule (`editable` fourni par le backend).
 */
export function ExercisesPanel() {
  const { t } = useTranslation()
  const queryClient = useQueryClient()
  const isDesktop = useMediaQuery('(min-width: 640px)')

  // Filtres synchronisés avec l'URL (`?q=…&muscle=…&group=…&scope=…&type=…&archived=1&page=…`).
  const [searchParams, setSearchParams] = useSearchParams()
  const search = searchParams.get('q') ?? ''
  const muscleParam = searchParams.get('muscle')
  const groupParam = searchParams.get('group')
  const scopeParam = searchParams.get('scope')
  const typeParam = searchParams.get('type')
  const archived = searchParams.get('archived') === '1'
  const page = Math.max(1, Number(searchParams.get('page') ?? '1') || 1)

  const setParam = (key: string, value: string | null) => {
    const next = new URLSearchParams(searchParams)
    if (value === null) next.delete(key)
    else next.set(key, value)
    // Un changement de filtre repart à la page 1.
    if (key !== 'page') next.delete('page')
    setSearchParams(next)
  }

  const filters: ExerciseListFilters = {
    search: search.trim() || undefined,
    muscle: muscleParam ?? undefined,
    muscles__muscle_group: groupParam ?? undefined,
    is_global: scopeParam === 'global' ? true : scopeParam === 'personal' ? false : null,
    movement_type: (MOVEMENT_TYPES as readonly string[]).includes(typeParam ?? '')
      ? (typeParam as MovementType)
      : undefined,
    // La liste backend ne masque pas les archivés par défaut : filtre explicite.
    is_archived: archived,
  }

  const [formOpen, setFormOpen] = useState(false)
  const [editing, setEditing] = useState<Exercise | null>(null)
  const [detail, setDetail] = useState<Exercise | null>(null)
  const [confirm, setConfirm] = useState<{ kind: 'archive' | 'delete'; exercise: Exercise } | null>(
    null,
  )
  const [confirming, setConfirming] = useState(false)
  const [confirmError, setConfirmError] = useState<string | null>(null)

  // Catalogue des groupes musculaires (filtre) — partagé avec le sélecteur.
  const { data: catalog } = useMuscleCatalog()

  const { data, isPending, isError, refetch } = useQuery({
    queryKey: queryKeys.exercises.list(page, filters),
    queryFn: () => listExercises(page, filters),
  })

  const onConfirm = async () => {
    if (!confirm || confirming) return // Protection contre le double envoi.
    setConfirming(true)
    setConfirmError(null)
    try {
      if (confirm.kind === 'archive') {
        await updateExercise(confirm.exercise.id, { is_archived: true })
        toast(t('exercises.archivedToast'))
      } else {
        await deleteExercise(confirm.exercise.id)
        toast(t('exercises.deletedToast'))
      }
      setConfirm(null)
      setDetail(null)
      void queryClient.invalidateQueries({ queryKey: queryKeys.exercises.all })
    } catch (error) {
      setConfirmError(
        error instanceof ApiError && error.status === 0
          ? t('auth.errors.network')
          : t('auth.errors.server'),
      )
    } finally {
      setConfirming(false)
    }
  }

  const openCreate = () => {
    setEditing(null)
    setFormOpen(true)
  }

  const openEdit = (exercise: Exercise) => {
    setEditing(exercise)
    setFormOpen(true)
  }

  const exercises = data?.results ?? []
  const pageCount = data ? Math.max(1, Math.ceil(data.count / PAGE_SIZE)) : 1

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow={t('exercises.eyebrow')}
        title={t('exercises.title')}
        description={t('exercises.description')}
        actions={
          <Button onClick={openCreate}>
            <Plus className="size-4" aria-hidden />
            {t('exercises.newExercise')}
          </Button>
        }
      />

      <Card>
        <CardContent className="space-y-4 pt-6">
          {/* Filtres synchronisés avec l'URL. Recherche pleine largeur, filtres en dessous. */}
          <div className="flex flex-col gap-3">
            <div className="relative">
              <label htmlFor="exercise-search" className="sr-only">
                {t('exercises.filter.searchLabel')}
              </label>
              <Search
                className="pointer-events-none absolute left-4 top-1/2 size-5 -translate-y-1/2 text-muted-foreground"
                aria-hidden
              />
              <Input
                id="exercise-search"
                type="search"
                value={search}
                onChange={(event) => setParam('q', event.target.value || null)}
                placeholder={t('exercises.filter.searchPlaceholder')}
                className="h-12 pl-12 pr-12 text-base [&::-webkit-search-cancel-button]:hidden [&::-webkit-search-decoration]:hidden"
              />
              {search ? (
                <button
                  type="button"
                  onClick={() => setParam('q', null)}
                  aria-label={t('exercises.filter.clearSearch')}
                  className="absolute right-2 top-1/2 flex size-8 -translate-y-1/2 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
                >
                  <X className="size-4" aria-hidden />
                </button>
              ) : null}
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <label htmlFor="exercise-muscle-filter" className="sr-only">
                {t('exercises.filter.muscleLabel')}
              </label>
              <Select
                value={muscleParam ?? ALL}
                onValueChange={(value) => setParam('muscle', value === ALL ? null : value)}
              >
                <SelectTrigger id="exercise-muscle-filter" className="w-48">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={ALL}>{t('exercises.filter.allMuscles')}</SelectItem>
                  {(catalog?.muscles ?? [])
                    .slice()
                    .sort((a, b) => a.name.localeCompare(b.name))
                    .map((muscle) => (
                      <SelectItem key={muscle.id} value={muscle.id}>
                        {muscle.name}
                      </SelectItem>
                    ))}
                </SelectContent>
              </Select>

              <label htmlFor="exercise-group-filter" className="sr-only">
                {t('exercises.filter.groupLabel')}
              </label>
              <Select
                value={groupParam ?? ALL}
                onValueChange={(value) => setParam('group', value === ALL ? null : value)}
              >
                <SelectTrigger id="exercise-group-filter" className="w-44">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={ALL}>{t('exercises.filter.allGroups')}</SelectItem>
                  {(catalog?.groups ?? []).map((group) => (
                    <SelectItem key={group.id} value={group.id}>
                      {group.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>

              <label htmlFor="exercise-scope-filter" className="sr-only">
                {t('exercises.filter.scopeLabel')}
              </label>
              <Select
                value={scopeParam ?? ALL}
                onValueChange={(value) => setParam('scope', value === ALL ? null : value)}
              >
                <SelectTrigger id="exercise-scope-filter" className="w-36">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={ALL}>{t('exercises.filter.allScopes')}</SelectItem>
                  <SelectItem value="global">{t('exercises.scope.global')}</SelectItem>
                  <SelectItem value="personal">{t('exercises.scope.personal')}</SelectItem>
                </SelectContent>
              </Select>

              <label htmlFor="exercise-type-filter" className="sr-only">
                {t('exercises.filter.typeLabel')}
              </label>
              <Select
                value={typeParam ?? ALL}
                onValueChange={(value) => setParam('type', value === ALL ? null : value)}
              >
                <SelectTrigger id="exercise-type-filter" className="w-40">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={ALL}>{t('exercises.filter.allTypes')}</SelectItem>
                  {MOVEMENT_TYPES.map((type) => (
                    <SelectItem key={type} value={type}>
                      {t(`exercises.movementTypes.${type}`)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>

              <label className="flex cursor-pointer items-center gap-2 text-sm">
                <Checkbox
                  checked={archived}
                  onCheckedChange={(checked) => setParam('archived', checked ? '1' : null)}
                />
                {t('exercises.filter.archivedOnly')}
              </label>
            </div>
          </div>

          <p className="text-sm text-muted-foreground" aria-live="polite">
            {t('exercises.count', { count: data?.count ?? 0 })}
          </p>

          {isError ? (
            <div role="alert" className="flex flex-col items-center gap-3 py-10 text-center">
              <p className="text-sm font-medium">{t('errorState.defaultTitle')}</p>
              <p className="max-w-sm text-sm text-muted-foreground">
                {t('errorState.defaultMessage')}
              </p>
              <Button variant="secondary" size="sm" onClick={() => void refetch()}>
                {t('common.retry')}
              </Button>
            </div>
          ) : isPending ? (
            <div className="space-y-3" aria-busy data-testid="exercises-loading">
              {[0, 1, 2].map((row) => (
                <div key={row} className="flex items-center gap-4">
                  <Skeleton className="h-5 w-1/3" />
                  <Skeleton className="h-5 w-1/5" />
                  <Skeleton className="hidden h-5 w-1/6 sm:block" />
                  <Skeleton className="ml-auto h-5 w-1/4" />
                </div>
              ))}
            </div>
          ) : exercises.length === 0 ? (
            <div className="flex flex-col items-center gap-2 py-10 text-center">
              <Dumbbell className="size-8 text-muted-foreground/60" aria-hidden />
              <p className="text-sm font-medium">{t('exercises.emptyTitle')}</p>
              <p className="max-w-sm text-sm text-muted-foreground">
                {t('exercises.emptyMessage')}
              </p>
            </div>
          ) : (
            <>
              {isDesktop ? (
                <div className="overflow-x-auto">
                  <table className="w-full border-collapse text-sm">
                    <thead>
                      <tr className="border-b border-border text-left text-muted-foreground">
                        <th scope="col" className="py-2 pr-4 font-medium">
                          {t('exercises.column.name')}
                        </th>
                        <th scope="col" className="py-2 pr-4 font-medium">
                          {t('exercises.column.scope')}
                        </th>
                        <th scope="col" className="py-2 pr-4 font-medium">
                          {t('exercises.column.movementType')}
                        </th>
                        <th scope="col" className="py-2 pr-4 font-medium">
                          {t('exercises.column.muscles')}
                        </th>
                        <th scope="col" className="py-2 text-right font-medium">
                          <span className="sr-only">{t('exercises.column.actions')}</span>
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {exercises.map((exercise) => (
                        <tr key={exercise.id} className="border-b border-border/60 last:border-0">
                          <td className="py-3 pr-4">
                            <div className="flex items-center gap-3">
                              <ExerciseThumbnail
                                animationUrl={exercise.animation_url}
                                imageUrl={exercise.image_url}
                                name={exercise.name}
                                className="size-12"
                              />
                              <div className="flex flex-wrap items-center gap-2">
                                <span className="font-medium">{exercise.name}</span>
                                {exercise.is_archived ? (
                                  <Badge variant="secondary">{t('exercises.archived')}</Badge>
                                ) : null}
                              </div>
                            </div>
                          </td>
                          <td className="py-3 pr-4">
                            <ScopeBadge isGlobal={exercise.is_global} />
                          </td>
                          <td className="py-3 pr-4 text-muted-foreground">
                            {exercise.movement_type
                              ? t(`exercises.movementTypes.${exercise.movement_type}`)
                              : '—'}
                          </td>
                          <td className="max-w-56 truncate py-3 pr-4 text-muted-foreground">
                            {muscleNames(exercise) || '—'}
                          </td>
                          <td className="py-3 text-right">
                            <div className="flex justify-end gap-1">
                              <Button variant="ghost" size="sm" onClick={() => setDetail(exercise)}>
                                {t('exercises.detailTitle')}
                              </Button>
                              {exercise.editable ? (
                                <>
                                  <Button
                                    variant="ghost"
                                    size="sm"
                                    onClick={() => openEdit(exercise)}
                                  >
                                    {t('exercises.edit')}
                                  </Button>
                                  {!exercise.is_archived ? (
                                    <Button
                                      variant="ghost"
                                      size="sm"
                                      onClick={() => {
                                        setConfirm({ kind: 'archive', exercise })
                                        setConfirmError(null)
                                      }}
                                    >
                                      {t('exercises.archive')}
                                    </Button>
                                  ) : null}
                                  {!exercise.is_global ? (
                                    <Button
                                      variant="ghost"
                                      size="sm"
                                      className="text-destructive hover:bg-destructive/10 hover:text-destructive"
                                      onClick={() => {
                                        setConfirm({ kind: 'delete', exercise })
                                        setConfirmError(null)
                                      }}
                                    >
                                      {t('exercises.delete')}
                                    </Button>
                                  ) : null}
                                </>
                              ) : null}
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <ul className="divide-y divide-border/60 overflow-hidden rounded-xl border border-border/60">
                  {exercises.map((exercise) => (
                    <li key={exercise.id} className="space-y-3 p-4">
                      <div className="flex items-start gap-3">
                        <ExerciseThumbnail
                          animationUrl={exercise.animation_url}
                          imageUrl={exercise.image_url}
                          name={exercise.name}
                          className="size-12"
                        />
                        <div className="min-w-0 space-y-2">
                          <p className="truncate text-sm font-medium">{exercise.name}</p>
                          <div className="flex flex-wrap items-center gap-2">
                            <ScopeBadge isGlobal={exercise.is_global} />
                            {exercise.is_archived ? (
                              <Badge variant="secondary">{t('exercises.archived')}</Badge>
                            ) : null}
                          </div>
                        </div>
                      </div>
                      <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-sm">
                        {exercise.movement_type ? (
                          <>
                            <dt className="text-muted-foreground">
                              {t('exercises.column.movementType')}
                            </dt>
                            <dd>{t(`exercises.movementTypes.${exercise.movement_type}`)}</dd>
                          </>
                        ) : null}
                        <dt className="text-muted-foreground">{t('exercises.column.muscles')}</dt>
                        <dd>{muscleNames(exercise) || '—'}</dd>
                      </dl>
                      <div className="flex flex-wrap gap-1">
                        <Button variant="secondary" size="sm" onClick={() => setDetail(exercise)}>
                          {t('exercises.detailTitle')}
                        </Button>
                        {exercise.editable ? (
                          <>
                            <Button
                              variant="secondary"
                              size="sm"
                              onClick={() => openEdit(exercise)}
                            >
                              {t('exercises.edit')}
                            </Button>
                            {!exercise.is_archived ? (
                              <Button
                                variant="secondary"
                                size="sm"
                                onClick={() => {
                                  setConfirm({ kind: 'archive', exercise })
                                  setConfirmError(null)
                                }}
                              >
                                {t('exercises.archive')}
                              </Button>
                            ) : null}
                            {!exercise.is_global ? (
                              <Button
                                variant="secondary"
                                size="sm"
                                className="text-destructive hover:bg-destructive/10 hover:text-destructive"
                                onClick={() => {
                                  setConfirm({ kind: 'delete', exercise })
                                  setConfirmError(null)
                                }}
                              >
                                {t('exercises.delete')}
                              </Button>
                            ) : null}
                          </>
                        ) : null}
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </>
          )}

          {data && !isError ? (
            <Paginator
              page={page}
              pageCount={pageCount}
              onFirst={() => setParam('page', '1')}
              onPrevious={() => setParam('page', String(page - 1))}
              onNext={() => setParam('page', String(page + 1))}
              onLast={() => setParam('page', String(pageCount))}
            />
          ) : null}
        </CardContent>
      </Card>

      <ExerciseFormDialog open={formOpen} onOpenChange={setFormOpen} exercise={editing} />

      {/* Détail d'un exercice : description, type de mouvement, muscles (nom + rôle). */}
      <ExerciseDetailDialog
        exercise={detail}
        onClose={() => setDetail(null)}
        onEdit={(exercise) => {
          setDetail(null)
          openEdit(exercise)
        }}
        onArchive={(exercise) => {
          setConfirm({ kind: 'archive', exercise })
          setConfirmError(null)
        }}
        onDelete={(exercise) => {
          setConfirm({ kind: 'delete', exercise })
          setConfirmError(null)
        }}
      />

      {/* Confirmation d'archivage ou de suppression. */}
      <Dialog open={confirm !== null} onOpenChange={(open) => !open && setConfirm(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              {confirm?.kind === 'archive'
                ? t('exercises.archiveTitle')
                : t('exercises.deleteTitle')}
            </DialogTitle>
            <DialogDescription>
              {confirm
                ? confirm.kind === 'archive'
                  ? t('exercises.archiveDescription', { name: confirm.exercise.name })
                  : t('exercises.deleteDescription', { name: confirm.exercise.name })
                : ''}
            </DialogDescription>
          </DialogHeader>
          {confirmError ? (
            <p role="alert" className="text-sm text-destructive">
              {confirmError}
            </p>
          ) : null}
          <DialogFooter>
            <Button variant="ghost" onClick={() => setConfirm(null)} disabled={confirming}>
              {t('exercises.cancel')}
            </Button>
            <Button variant="destructive" onClick={() => void onConfirm()} disabled={confirming}>
              {confirming
                ? confirm?.kind === 'archive'
                  ? t('exercises.archiving')
                  : t('exercises.deleting')
                : confirm?.kind === 'archive'
                  ? t('exercises.confirmArchive')
                  : t('exercises.confirmDelete')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}

/** Détail d'un exercice (lecture seule) : description, type de mouvement, muscles (nom + rôle). */
function ExerciseDetailDialog({
  exercise,
  onClose,
  onEdit,
  onArchive,
  onDelete,
}: {
  exercise: Exercise | null
  onClose: () => void
  onEdit: (exercise: Exercise) => void
  onArchive: (exercise: Exercise) => void
  onDelete: (exercise: Exercise) => void
}) {
  const { t } = useTranslation()
  if (!exercise) return null

  const meta = [exercise.equipment, exercise.body_part, exercise.category].filter(
    (value): value is string => Boolean(value),
  )

  return (
    <Dialog open={exercise !== null} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{exercise.name}</DialogTitle>
          <DialogDescription>
            <ScopeBadge isGlobal={exercise.is_global} />
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          <ExerciseThumbnail
            animationUrl={exercise.animation_url}
            imageUrl={exercise.image_url}
            name={exercise.name}
            className="mx-auto aspect-square w-full max-w-72 rounded-xl"
          />
          {meta.length > 0 ? (
            <ul
              className="flex flex-wrap justify-center gap-1.5"
              aria-label={t('exercises.detail.tagsLabel')}
            >
              {meta.map((tag) => (
                <li key={tag}>
                  <Badge variant="secondary">{tag}</Badge>
                </li>
              ))}
            </ul>
          ) : null}
          {exercise.description ? (
            <p className="text-sm text-muted-foreground">{exercise.description}</p>
          ) : null}
          <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-sm">
            {exercise.movement_type ? (
              <>
                <dt className="text-muted-foreground">{t('exercises.column.movementType')}</dt>
                <dd>{t(`exercises.movementTypes.${exercise.movement_type}`)}</dd>
              </>
            ) : null}
            <dt className="text-muted-foreground">{t('exercises.column.muscles')}</dt>
            <dd>
              {exercise.muscles.length === 0 ? (
                '—'
              ) : (
                <ul className="space-y-1">
                  {exercise.muscles.map((entry) => (
                    <li key={entry.id}>
                      {entry.muscle.name}{' '}
                      <span className="text-muted-foreground">
                        ({t(`exercises.roles.${entry.role}`)})
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </dd>
          </dl>

          {exercise.instructions.length > 0 ? (
            <section aria-labelledby="exercise-detail-instructions">
              <h3 id="exercise-detail-instructions" className="mb-2 text-sm font-semibold">
                {t('exercises.detail.howTo')}
              </h3>
              <ol className="space-y-2 text-sm text-muted-foreground">
                {exercise.instructions.map((step, index) => (
                  <li key={index} className="flex gap-2">
                    <span
                      className="flex size-5 shrink-0 items-center justify-center rounded-full bg-muted text-xs font-semibold text-foreground"
                      aria-hidden
                    >
                      {index + 1}
                    </span>
                    <span>{step}</span>
                  </li>
                ))}
              </ol>
            </section>
          ) : null}
        </div>

        <DialogFooter>
          {exercise.editable ? (
            <>
              {!exercise.is_global ? (
                <Button
                  variant="secondary"
                  className="text-destructive hover:bg-destructive/10 hover:text-destructive"
                  onClick={() => onDelete(exercise)}
                >
                  {t('exercises.delete')}
                </Button>
              ) : null}
              {!exercise.is_archived ? (
                <Button variant="secondary" onClick={() => onArchive(exercise)}>
                  {t('exercises.archive')}
                </Button>
              ) : null}
              <Button variant="secondary" onClick={() => onEdit(exercise)}>
                {t('exercises.edit')}
              </Button>
            </>
          ) : null}
          <Button variant="ghost" onClick={onClose}>
            {t('common.close')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
