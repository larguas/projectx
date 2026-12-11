import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Dumbbell, Plus } from 'lucide-react'
import { toast } from 'sonner'
import { useSearchParams } from 'react-router'
import { useTranslation } from 'react-i18next'
import { useState } from 'react'

import { ApiError } from '@/api/client'
import { queryKeys } from '@/api/queryKeys'
import { PageHeader } from '@/components/PageHeader'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Skeleton } from '@/components/ui/skeleton'
import { useMediaQuery } from '@/hooks/useMediaQuery'

import { WorkoutBuilder } from './WorkoutBuilder'
import { WorkoutDetailDialog } from './WorkoutDetailDialog'
import { WorkoutFormDialog } from './WorkoutFormDialog'
import { deleteWorkout, getWorkout, listWorkouts, type Workout } from './workoutApi'
import { formatDateTime } from './workoutFormat'

/**
 * Entraînements (F08) : liste des plans visibles (propres + partages
 * `sessions:read`), création via `WorkoutFormDialog`, consultation en lecture
 * seule via `WorkoutDetailDialog` (clic sur une ligne ou carte), construction
 * dans `WorkoutBuilder` (réordonnancement dnd-kit, séries/reps cibles,
 * enregistrement par remplacement intégral des lignes), suppression confirmée.
 */
export function WorkoutsPanel() {
  const { t, i18n } = useTranslation()
  const queryClient = useQueryClient()
  const isDesktop = useMediaQuery('(min-width: 640px)')

  // Pagination synchronisée avec l'URL (`?page=…`).
  const [searchParams, setSearchParams] = useSearchParams()
  const page = Math.max(1, Number(searchParams.get('page') ?? '1') || 1)
  const setPage = (next: number) => {
    const params = new URLSearchParams(searchParams)
    if (next <= 1) params.delete('page')
    else params.set('page', String(next))
    setSearchParams(params)
  }

  const [createOpen, setCreateOpen] = useState(false)
  const [building, setBuilding] = useState<Workout | null>(null)
  const [detail, setDetail] = useState<Workout | null>(null)
  const [deleteTarget, setDeleteTarget] = useState<Workout | null>(null)
  const [deleting, setDeleting] = useState(false)
  const [deleteError, setDeleteError] = useState<string | null>(null)

  // Le constructeur charge le détail (lignes ordonnées) à l'ouverture.
  const { data: buildingDetail } = useQuery({
    queryKey: queryKeys.workouts.detail(building?.id ?? ''),
    queryFn: () => getWorkout(building!.id),
    enabled: building !== null,
  })

  const { data, isPending, isError, refetch } = useQuery({
    queryKey: queryKeys.workouts.list(page),
    queryFn: () => listWorkouts(page),
  })

  const onConfirmDelete = async () => {
    if (!deleteTarget || deleting) return // Protection contre le double envoi.
    setDeleting(true)
    setDeleteError(null)
    try {
      await deleteWorkout(deleteTarget.id)
      toast(t('workouts.deletedToast'))
      setDeleteTarget(null)
      void queryClient.invalidateQueries({ queryKey: queryKeys.workouts.all })
    } catch (error) {
      setDeleteError(
        error instanceof ApiError && error.status === 0
          ? t('auth.errors.network')
          : t('auth.errors.server'),
      )
    } finally {
      setDeleting(false)
    }
  }

  const formatUpdated = (value: string) => formatDateTime(value, i18n.resolvedLanguage ?? 'fr')

  // Vue constructeur (le plan est chargé avant de monter le builder).
  if (building) {
    return buildingDetail ? (
      <WorkoutBuilder workout={buildingDetail} onBack={() => setBuilding(null)} />
    ) : (
      <div className="space-y-3" aria-busy>
        <Skeleton className="h-9 w-full" />
        <Skeleton className="h-64 w-full" />
      </div>
    )
  }

  const workouts = data?.results ?? []

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow={t('workouts.eyebrow')}
        title={t('workouts.title')}
        description={t('workouts.description')}
        actions={
          <Button onClick={() => setCreateOpen(true)}>
            <Plus className="size-4" aria-hidden />
            {t('workouts.newWorkout')}
          </Button>
        }
      />

      <Card>
        <CardContent className="space-y-4 pt-6">
          <p className="text-sm text-muted-foreground" aria-live="polite">
            {t('workouts.count', { count: data?.count ?? 0 })}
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
            <div className="space-y-3" aria-busy data-testid="workouts-loading">
              {[0, 1, 2].map((row) => (
                <div key={row} className="flex items-center gap-4">
                  <Skeleton className="h-5 w-1/3" />
                  <Skeleton className="h-5 w-1/5" />
                  <Skeleton className="hidden h-5 w-1/6 sm:block" />
                  <Skeleton className="ml-auto h-5 w-1/4" />
                </div>
              ))}
            </div>
          ) : workouts.length === 0 ? (
            <div className="flex flex-col items-center gap-2 py-10 text-center">
              <Dumbbell className="size-8 text-muted-foreground/60" aria-hidden />
              <p className="text-sm font-medium">{t('workouts.emptyTitle')}</p>
              <p className="max-w-sm text-sm text-muted-foreground">{t('workouts.emptyMessage')}</p>
              <Button
                variant="secondary"
                size="sm"
                className="mt-2"
                onClick={() => setCreateOpen(true)}
              >
                {t('workouts.newWorkout')}
              </Button>
            </div>
          ) : (
            <>
              {isDesktop ? (
                <div className="overflow-x-auto">
                  <table className="w-full border-collapse text-sm">
                    <thead>
                      <tr className="border-b border-border text-left text-muted-foreground">
                        <th scope="col" className="py-2 pr-4 font-medium">
                          {t('workouts.column.name')}
                        </th>
                        <th scope="col" className="py-2 pr-4 font-medium">
                          {t('workouts.column.athlete')}
                        </th>
                        <th scope="col" className="py-2 pr-4 font-medium">
                          {t('workouts.column.exercises')}
                        </th>
                        <th scope="col" className="py-2 pr-4 font-medium">
                          {t('workouts.column.updated')}
                        </th>
                        <th scope="col" className="py-2 text-right font-medium">
                          <span className="sr-only">{t('workouts.column.actions')}</span>
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {workouts.map((workout) => (
                        // Ligne entière cliquable (confort souris) ; clavier et
                        // lecteurs d'écran passent par le bouton du nom.
                        <tr
                          key={workout.id}
                          onClick={() => setDetail(workout)}
                          className="cursor-pointer border-b border-border/60 last:border-0 hover:bg-accent/40"
                        >
                          <td className="py-3 pr-4 font-medium">
                            <button
                              type="button"
                              onClick={() => setDetail(workout)}
                              className="max-w-full truncate text-left font-medium underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
                            >
                              {workout.name}
                            </button>
                          </td>
                          <td className="py-3 pr-4 text-muted-foreground">
                            {workout.athlete
                              ? workout.athlete.sport || '—'
                              : t('workouts.noAthlete')}
                          </td>
                          <td className="py-3 pr-4 text-muted-foreground">
                            {t('workouts.exerciseCount', { count: workout.exercises.length })}
                          </td>
                          <td className="py-3 pr-4 text-muted-foreground">
                            {formatUpdated(workout.updated_at)}
                          </td>
                          <td className="py-3 text-right">
                            <div className="flex justify-end gap-1">
                              <Button
                                variant="ghost"
                                size="sm"
                                onClick={(event) => {
                                  event.stopPropagation() // Pas le détail : le constructeur.
                                  setBuilding(workout)
                                }}
                              >
                                {t('workouts.edit')}
                              </Button>
                              {workout.editable ? (
                                <Button
                                  variant="ghost"
                                  size="sm"
                                  className="text-destructive hover:bg-destructive/10 hover:text-destructive"
                                  onClick={(event) => {
                                    event.stopPropagation() // Pas le détail : la confirmation.
                                    setDeleteTarget(workout)
                                    setDeleteError(null)
                                  }}
                                >
                                  {t('workouts.delete')}
                                </Button>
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
                  {workouts.map((workout) => (
                    // Carte entière cliquable (confort souris) ; clavier et
                    // lecteurs d'écran passent par le bouton du nom —
                    // disables justifiés, même convention que `Minimap`.
                    // eslint-disable-next-line jsx-a11y/no-noninteractive-element-interactions, jsx-a11y/click-events-have-key-events
                    <li
                      key={workout.id}
                      onClick={() => setDetail(workout)}
                      className="cursor-pointer space-y-3 p-4 hover:bg-accent/40"
                    >
                      <div className="flex items-start justify-between gap-3">
                        <button
                          type="button"
                          onClick={() => setDetail(workout)}
                          className="min-w-0 flex-1 truncate text-left text-sm font-medium underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
                        >
                          {workout.name}
                        </button>
                        {workout.editable ? (
                          <Button
                            variant="ghost"
                            size="sm"
                            className="shrink-0 text-destructive hover:bg-destructive/10 hover:text-destructive"
                            onClick={(event) => {
                              event.stopPropagation() // Pas le détail : la confirmation.
                              setDeleteTarget(workout)
                              setDeleteError(null)
                            }}
                          >
                            {t('workouts.delete')}
                          </Button>
                        ) : null}
                      </div>
                      <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-sm">
                        <dt className="text-muted-foreground">{t('workouts.column.athlete')}</dt>
                        <dd>
                          {workout.athlete ? workout.athlete.sport || '—' : t('workouts.noAthlete')}
                        </dd>
                        <dt className="text-muted-foreground">{t('workouts.column.exercises')}</dt>
                        <dd>{t('workouts.exerciseCount', { count: workout.exercises.length })}</dd>
                        <dt className="text-muted-foreground">{t('workouts.column.updated')}</dt>
                        <dd>{formatUpdated(workout.updated_at)}</dd>
                      </dl>
                      <Button
                        variant="secondary"
                        size="sm"
                        onClick={(event) => {
                          event.stopPropagation() // Pas le détail : le constructeur.
                          setBuilding(workout)
                        }}
                      >
                        {t('workouts.edit')}
                      </Button>
                    </li>
                  ))}
                </ul>
              )}

              <div className="flex items-center justify-between">
                <Button
                  variant="ghost"
                  size="sm"
                  disabled={!data?.previous}
                  onClick={() => setPage(page - 1)}
                >
                  {t('dataTable.previous')}
                </Button>
                <span className="text-sm text-muted-foreground" aria-live="polite">
                  {t('workouts.pageInfo', { page })}
                </span>
                <Button
                  variant="ghost"
                  size="sm"
                  disabled={!data?.next}
                  onClick={() => setPage(page + 1)}
                >
                  {t('dataTable.next')}
                </Button>
              </div>
            </>
          )}
        </CardContent>
      </Card>

      <WorkoutFormDialog
        open={createOpen}
        onOpenChange={setCreateOpen}
        onCreated={(workout) => setBuilding(workout)}
      />

      {/* Détail en lecture seule : un clic sur une ligne (ou carte) de la liste. */}
      <WorkoutDetailDialog
        workout={detail}
        onOpenChange={(open) => {
          if (!open) setDetail(null)
        }}
        onEdit={() => {
          const target = detail
          setDetail(null)
          if (target !== null) setBuilding(target)
        }}
      />

      {/* Confirmation de suppression. */}
      <Dialog open={deleteTarget !== null} onOpenChange={(open) => !open && setDeleteTarget(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t('workouts.deleteTitle')}</DialogTitle>
            <DialogDescription>
              {deleteTarget ? t('workouts.deleteDescription', { name: deleteTarget.name }) : ''}
            </DialogDescription>
          </DialogHeader>
          {deleteError ? (
            <p role="alert" className="text-sm text-destructive">
              {deleteError}
            </p>
          ) : null}
          <DialogFooter>
            <Button variant="ghost" onClick={() => setDeleteTarget(null)} disabled={deleting}>
              {t('workouts.cancel')}
            </Button>
            <Button
              variant="destructive"
              onClick={() => void onConfirmDelete()}
              disabled={deleting}
            >
              {deleting ? t('workouts.deleting') : t('workouts.confirmDelete')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
