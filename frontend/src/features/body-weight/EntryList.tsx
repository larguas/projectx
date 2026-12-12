/**
 * F22 — Historique des pesées.
 *
 * Liste antéchronologique (ordre fourni par le backend) avec modification et
 * suppression. La suppression est confirmée dans un dialogue (irréversible
 * côté backend, resynchronisation du profil après coup).
 *
 * Compacte par défaut : cinq pesées, un « Tout afficher » déplie la page
 * courante (retour utilisateur). La pagination serveur ne subsiste que si la
 * page déborde (au-delà de la page par défaut du backend).
 */

import { useId, useState } from 'react'
import { ChevronDown, ChevronUp, Pencil, Scale, Trash2 } from 'lucide-react'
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

import { useDeleteWeightEntry } from './hooks'
import type { WeightEntry } from './bodyWeightApi'

/** Nombre de pesées affichées avant dépliage (liste compacte, retour utilisateur). */
export const COLLAPSED_COUNT = 5

interface EntryListProps {
  athleteId: string
  entries: WeightEntry[] | undefined
  isPending: boolean
  isError: boolean
  onRetry: () => void
  page: number
  hasNext: boolean
  hasPrevious: boolean
  onPageChange: (page: number) => void
  /** Ouvre le dialogue de saisie en édition. */
  onEdit: (entry: WeightEntry) => void
  /** Ouvre le dialogue de saisie en création (état vide). */
  onCreate: () => void
}

export function EntryList({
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
}: EntryListProps) {
  const { t, i18n } = useTranslation()
  const [deleteTarget, setDeleteTarget] = useState<WeightEntry | null>(null)
  // Liste compacte par défaut : « Tout afficher » déplie la page courante.
  const [expanded, setExpanded] = useState(false)
  const listId = useId()

  const deleteEntry = useDeleteWeightEntry(athleteId)

  const formatDate = (iso: string) =>
    new Intl.DateTimeFormat(i18n.language, { dateStyle: 'medium' }).format(new Date(iso))
  const formatKg = (value: number) =>
    `${new Intl.NumberFormat(i18n.language, { maximumFractionDigits: 1 }).format(value)} kg`

  const onConfirmDelete = async () => {
    if (deleteTarget === null || deleteEntry.isPending) return
    try {
      await deleteEntry.mutateAsync(deleteTarget.id)
      toast(t('bodyWeight.entry.deleted'))
      setDeleteTarget(null)
    } catch (error) {
      toast(
        error instanceof ApiError
          ? authErrorMessage(error, {
              network: t('auth.errors.network'),
              fallback: t('bodyWeight.errors.delete'),
            })
          : t('bodyWeight.errors.delete'),
      )
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>{t('bodyWeight.history.title')}</CardTitle>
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
            title={t('bodyWeight.history.emptyTitle')}
            message={t('bodyWeight.history.emptyMessage')}
            actionLabel={t('bodyWeight.history.emptyAction')}
            onAction={onCreate}
          />
        ) : (
          <>
            <ul
              id={listId}
              aria-label={t('bodyWeight.history.title')}
              className="flex flex-col divide-y divide-border/60"
            >
              {(expanded ? entries : entries.slice(0, COLLAPSED_COUNT)).map((entry) => (
                <li
                  key={entry.id}
                  className="flex flex-wrap items-center gap-x-4 gap-y-2 py-3 first:pt-0 last:pb-0"
                >
                  <Scale className="size-4 shrink-0 text-muted-foreground" aria-hidden />
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-medium tabular-nums">{formatKg(entry.weight_kg)}</p>
                    <p className="text-xs text-muted-foreground">
                      {formatDate(entry.measured_on)}
                      {entry.notes ? ` — ${entry.notes}` : ''}
                    </p>
                  </div>
                  <div className="flex shrink-0 items-center gap-1">
                    <Button
                      variant="ghost"
                      size="icon"
                      aria-label={t('bodyWeight.history.editAria', {
                        date: formatDate(entry.measured_on),
                      })}
                      onClick={() => onEdit(entry)}
                    >
                      <Pencil aria-hidden className="size-4" />
                    </Button>
                    <Button
                      variant="ghost"
                      size="icon"
                      aria-label={t('bodyWeight.history.deleteAria', {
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

            <div className="mt-4 flex flex-col gap-2">
              {entries.length > COLLAPSED_COUNT && (
                <Button
                  variant="ghost"
                  size="sm"
                  aria-expanded={expanded}
                  aria-controls={listId}
                  onClick={() => setExpanded((current) => !current)}
                  className="self-center"
                >
                  {expanded
                    ? t('bodyWeight.history.collapse')
                    : t('bodyWeight.history.expand', { count: entries.length })}
                  {expanded ? (
                    <ChevronUp aria-hidden className="size-4" />
                  ) : (
                    <ChevronDown aria-hidden className="size-4" />
                  )}
                </Button>
              )}
              {(hasNext || hasPrevious) && (
                <div className="flex items-center justify-between">
                  <Button
                    variant="ghost"
                    size="sm"
                    disabled={!hasPrevious}
                    onClick={() => onPageChange(page - 1)}
                  >
                    {t('dataTable.previous')}
                  </Button>
                  <span className="text-sm text-muted-foreground" aria-live="polite">
                    {t('bodyWeight.history.pageInfo', { page })}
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
            </div>
          </>
        )}
      </CardContent>

      {/* Confirmation de suppression d'une pesée. */}
      <Dialog open={deleteTarget !== null} onOpenChange={(open) => !open && setDeleteTarget(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t('bodyWeight.history.deleteTitle')}</DialogTitle>
            <DialogDescription>
              {deleteTarget
                ? t('bodyWeight.history.deleteDescription', {
                    date: formatDate(deleteTarget.measured_on),
                    weight: formatKg(deleteTarget.weight_kg),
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
              {t('bodyWeight.history.cancel')}
            </Button>
            <Button
              variant="destructive"
              onClick={() => void onConfirmDelete()}
              disabled={deleteEntry.isPending}
            >
              {deleteEntry.isPending
                ? t('bodyWeight.history.deleting')
                : t('bodyWeight.history.confirmDelete')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Card>
  )
}
