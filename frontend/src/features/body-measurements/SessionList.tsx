/**
 * F24 — Historique des séances de mensurations.
 *
 * Liste antéchronologique (ordre fourni par le backend) avec modification et
 * suppression. La suppression est confirmée dans un dialogue (irréversible
 * côté backend). Compacte : la pagination serveur ne subsiste que si la page
 * déborde (même motif que l'historique des pesées, F22).
 */

import { useState } from 'react'
import { Pencil, Ruler, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import { useTranslation } from 'react-i18next'

import { ApiError } from '@/api/client'
import { EmptyState } from '@/components/EmptyState'
import { ErrorState } from '@/components/ErrorState'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Skeleton } from '@/components/ui/skeleton'
import { authErrorMessage } from '@/features/authentication/authErrors'

import { useDeleteMeasurementEntry } from './hooks'
import type { MeasurementEntry } from './measurementsApi'

interface SessionListProps {
  athleteId: string
  entries: MeasurementEntry[] | undefined
  isPending: boolean
  isError: boolean
  onRetry: () => void
  page: number
  hasNext: boolean
  hasPrevious: boolean
  onPageChange: (page: number) => void
  /** Ouvre le dialogue de saisie en édition. */
  onEdit: (entry: MeasurementEntry) => void
  /** Ouvre le dialogue de saisie en création (état vide). */
  onCreate: () => void
}

export function SessionList({
  athleteId,
  entries,
  isPending,
  isError,
  onRetry,
  page,
  hasNext,
  hasPrevious,
  onPageChange,
  onEdit,
  onCreate,
}: SessionListProps) {
  const { t, i18n } = useTranslation()
  const [deleteTarget, setDeleteTarget] = useState<MeasurementEntry | null>(null)

  const deleteEntry = useDeleteMeasurementEntry(athleteId)

  const formatDate = (iso: string) =>
    new Intl.DateTimeFormat(i18n.language, { dateStyle: 'medium' }).format(new Date(iso))

  const onConfirmDelete = async () => {
    if (deleteTarget === null || deleteEntry.isPending) return
    try {
      await deleteEntry.mutateAsync(deleteTarget.id)
      toast(t('bodyMeasurements.entry.deleted'))
      setDeleteTarget(null)
    } catch (error) {
      toast(
        error instanceof ApiError
          ? authErrorMessage(error, {
              network: t('auth.errors.network'),
              fallback: t('bodyMeasurements.errors.delete'),
            })
          : t('bodyMeasurements.errors.delete'),
      )
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>{t('bodyMeasurements.history.title')}</CardTitle>
      </CardHeader>
      <CardContent>
        {isPending ? (
          <div className="flex flex-col gap-3" aria-busy>
            {[0, 1, 2].map((index) => (
              <Skeleton key={index} className="h-12 w-full" />
            ))}
          </div>
        ) : isError ? (
          <ErrorState onRetry={onRetry} />
        ) : entries === undefined || entries.length === 0 ? (
          <EmptyState
            title={t('bodyMeasurements.history.emptyTitle')}
            message={t('bodyMeasurements.history.emptyMessage')}
            actionLabel={t('bodyMeasurements.history.emptyAction')}
            onAction={onCreate}
          />
        ) : (
          <>
            <ul
              aria-label={t('bodyMeasurements.history.title')}
              className="flex flex-col divide-y divide-border/60"
            >
              {entries.map((entry) => (
                <li
                  key={entry.id}
                  className="flex flex-wrap items-center gap-x-4 gap-y-2 py-3 first:pt-0 last:pb-0"
                >
                  <Ruler className="size-4 shrink-0 text-muted-foreground" aria-hidden />
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-medium tabular-nums">
                      {formatDate(entry.measured_on)}
                    </p>
                    <p className="text-xs text-muted-foreground">
                      {t('bodyMeasurements.history.pointsCount', {
                        count: entry.values.length,
                      })}
                      {entry.notes ? ` — ${entry.notes}` : ''}
                    </p>
                  </div>
                  <div className="flex shrink-0 items-center gap-1">
                    <Button
                      variant="ghost"
                      size="icon"
                      aria-label={t('bodyMeasurements.history.editAria', {
                        date: formatDate(entry.measured_on),
                      })}
                      onClick={() => onEdit(entry)}
                    >
                      <Pencil aria-hidden className="size-4" />
                    </Button>
                    <Button
                      variant="ghost"
                      size="icon"
                      aria-label={t('bodyMeasurements.history.deleteAria', {
                        date: formatDate(entry.measured_on),
                      })}
                      onClick={() => setDeleteTarget(entry)}
                    >
                      <Trash2 aria-hidden className="size-4" />
                    </Button>
                  </div>
                </li>
              ))}
            </ul>

            {(hasNext || hasPrevious) && (
              <div className="mt-4 flex items-center justify-between">
                <Button
                  variant="ghost"
                  size="sm"
                  disabled={!hasPrevious}
                  onClick={() => onPageChange(page - 1)}
                >
                  {t('dataTable.previous')}
                </Button>
                <span className="text-sm text-muted-foreground" aria-live="polite">
                  {t('bodyMeasurements.history.pageInfo', { page })}
                </span>
                <Button
                  variant="ghost"
                  size="sm"
                  disabled={!hasNext}
                  onClick={() => onPageChange(page + 1)}
                >
                  {t('dataTable.next')}
                </Button>
              </div>
            )}
          </>
        )}
      </CardContent>

      {/* Confirmation de suppression d'une séance. */}
      <Dialog open={deleteTarget !== null} onOpenChange={(open) => !open && setDeleteTarget(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t('bodyMeasurements.history.deleteTitle')}</DialogTitle>
            <DialogDescription>
              {deleteTarget
                ? t('bodyMeasurements.history.deleteDescription', {
                    date: formatDate(deleteTarget.measured_on),
                    count: deleteTarget.values.length,
                  })
                : ''}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button
              variant="ghost"
              onClick={() => setDeleteTarget(null)}
              disabled={deleteEntry.isPending}
            >
              {t('bodyMeasurements.history.cancel')}
            </Button>
            <Button
              variant="destructive"
              onClick={() => void onConfirmDelete()}
              disabled={deleteEntry.isPending}
            >
              {deleteEntry.isPending
                ? t('bodyMeasurements.history.deleting')
                : t('bodyMeasurements.history.confirmDelete')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Card>
  )
}
