import { useInfiniteQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { zodResolver } from '@hookform/resolvers/zod'
import type { TFunction } from 'i18next'
import { Info, Pencil, Plus, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import { useTranslation } from 'react-i18next'
import { useState } from 'react'
import { useForm } from 'react-hook-form'
import { z } from 'zod'

import { ApiError } from '@/api/client'
import { queryKeys } from '@/api/queryKeys'
import { authErrorMessage, attachFieldErrors } from '@/features/authentication/authErrors'
import { EmptyState } from '@/components/EmptyState'
import { ErrorState } from '@/components/ErrorState'
import { Badge } from '@/components/ui/badge'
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
import { Input } from '@/components/ui/input'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { Skeleton } from '@/components/ui/skeleton'

import { formatOffsetMs } from '../format'
import {
  createAnnotation,
  deleteAnnotation,
  listAnnotations,
  updateAnnotation,
  type Annotation,
  type AnnotationInput,
  type AnnotationKind,
  type SessionDetailData,
} from '../sessionApi'

/** Types d'annotation (valeurs du backend) — l'ordre suit la liste du schéma. */
const ANNOTATION_KINDS = [
  'set_start',
  'set_end',
  'rep_start',
  'rep_end',
  'note',
  'artifact',
  'sync_pulse',
] as const satisfies readonly AnnotationKind[]

interface AnnotationFormValues {
  kind: AnnotationKind
  offset_ms: number
  text: string
}

function buildAnnotationSchema(t: TFunction) {
  return z.object({
    kind: z.enum(ANNOTATION_KINDS),
    offset_ms: z.number().int().min(0, t('sessions.annotations.errors.offsetInvalid')),
    text: z.string().max(500),
  })
}

/** Codes d'erreurs stables du backend → messages dédiés (jamais de message brut). */
function annotationErrorMessage(error: unknown, t: TFunction): string {
  if (error instanceof ApiError) {
    switch (error.code) {
      case 'forbidden':
        return t('sessions.annotations.errors.forbidden')
      case 'conflict':
        return t('sessions.annotations.errors.conflict')
      case 'validation':
        return t('sessions.annotations.errors.validation')
    }
  }
  return authErrorMessage(error, {
    network: t('auth.errors.network'),
    fallback: t('auth.errors.server'),
  })
}

/**
 * Onglet « Annotations » (F10) : liste triée par temps, création/édition/
 * suppression. Autorisées pendant `recording` et après `completed`, jamais sur
 * une séance annulée (`annotation_blocked`, 409 — expliqué à l'utilisateur).
 */
export function AnnotationsTab({
  sessionId,
  session,
}: {
  sessionId: string
  session: SessionDetailData
}) {
  const { t } = useTranslation()
  const queryClient = useQueryClient()

  // Droits : le backend reste l'autorité (403/409 gérés) ; ici, confort d'interface.
  const canAnnotate = session.status === 'recording' || session.status === 'completed'
  const canEdit = canAnnotate && session.editable

  const [editing, setEditing] = useState<Annotation | null>(null)
  const [deleting, setDeleting] = useState<Annotation | null>(null)

  const annotationsQuery = useInfiniteQuery({
    queryKey: queryKeys.sessions.annotations(sessionId),
    queryFn: ({ pageParam }) => listAnnotations(sessionId, pageParam),
    initialPageParam: 1,
    getNextPageParam: (lastPage, allPages) => (lastPage.next ? allPages.length + 1 : undefined),
  })

  const invalidate = () => {
    void queryClient.invalidateQueries({ queryKey: queryKeys.sessions.annotations(sessionId) })
  }

  const deleteMutation = useMutation({
    mutationFn: (annotationId: string) => deleteAnnotation(sessionId, annotationId),
    onSuccess: () => {
      toast(t('sessions.annotations.deleted'))
      setDeleting(null)
      invalidate()
    },
    onError: (error) => toast.error(annotationErrorMessage(error, t)),
  })

  const annotations = annotationsQuery.data?.pages.flatMap((page) => page.results) ?? []

  return (
    <div className="space-y-4">
      {!canAnnotate ? (
        <InfoBanner message={blockedMessage(session.status, t)} />
      ) : !session.editable ? (
        <InfoBanner message={t('sessions.annotations.readOnly')} />
      ) : null}

      {canEdit ? <AddAnnotationForm sessionId={sessionId} onCreated={invalidate} /> : null}

      {annotationsQuery.isError ? (
        <ErrorState onRetry={() => void annotationsQuery.refetch()} />
      ) : annotationsQuery.isPending ? (
        <div className="space-y-3" aria-busy>
          {[0, 1].map((row) => (
            <Skeleton key={row} className="h-12 w-full rounded-lg" />
          ))}
        </div>
      ) : annotations.length === 0 ? (
        <EmptyState
          title={t('sessions.annotations.emptyTitle')}
          message={t('sessions.annotations.emptyMessage')}
        />
      ) : (
        <>
          <ul className="space-y-2" data-testid="annotations-list">
            {annotations.map((annotation) => (
              <AnnotationRow
                key={annotation.id}
                annotation={annotation}
                canEdit={canEdit}
                onEdit={() => setEditing(annotation)}
                onDelete={() => setDeleting(annotation)}
              />
            ))}
          </ul>

          {annotationsQuery.hasNextPage ? (
            <div className="flex justify-center">
              <Button
                variant="ghost"
                size="sm"
                disabled={annotationsQuery.isFetchingNextPage}
                onClick={() => void annotationsQuery.fetchNextPage()}
              >
                {t('sessions.annotations.loadMore')}
              </Button>
            </div>
          ) : null}
        </>
      )}

      {editing ? (
        <EditAnnotationDialog
          key={editing.id}
          sessionId={sessionId}
          annotation={editing}
          onClose={() => setEditing(null)}
          onSaved={invalidate}
        />
      ) : null}

      <Dialog
        open={deleting !== null}
        onOpenChange={(open) => {
          if (!open) setDeleting(null)
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t('sessions.annotations.deleteTitle')}</DialogTitle>
            <DialogDescription>{t('sessions.annotations.deleteMessage')}</DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setDeleting(null)}>
              {t('sessions.annotations.cancelAction')}
            </Button>
            <Button
              variant="destructive"
              disabled={deleteMutation.isPending}
              onClick={() => {
                if (deleting) void deleteMutation.mutateAsync(deleting.id).catch(() => undefined)
              }}
            >
              {t('sessions.annotations.delete')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}

/** Message dédié par statut bloquant (jamais de message brut du backend). */
function blockedMessage(status: SessionDetailData['status'], t: TFunction): string {
  switch (status) {
    case 'created':
      return t('sessions.annotations.blockedCreated')
    case 'cancelled':
      return t('sessions.annotations.blockedCancelled')
    case 'failed':
      return t('sessions.annotations.blockedFailed')
    default:
      return ''
  }
}

function InfoBanner({ message }: { message: string }) {
  if (!message) return null
  return (
    <p className="flex items-start gap-2 rounded-lg border border-border bg-muted/50 px-3 py-2.5 text-sm text-muted-foreground">
      <Info className="mt-0.5 size-4 shrink-0" aria-hidden />
      {message}
    </p>
  )
}

interface AddAnnotationFormProps {
  sessionId: string
  onCreated: () => void
}

/** Formulaire d'ajout rapide (RHF + Zod) : type, décalage, texte. */
function AddAnnotationForm({ sessionId, onCreated }: AddAnnotationFormProps) {
  const { t } = useTranslation()
  const [formError, setFormError] = useState<string | null>(null)

  const form = useForm<AnnotationFormValues>({
    resolver: zodResolver(buildAnnotationSchema(t)),
    defaultValues: { kind: 'note', offset_ms: 0, text: '' },
  })

  const mutation = useMutation({
    mutationFn: (input: AnnotationInput) => createAnnotation(sessionId, input),
    onSuccess: () => {
      toast(t('sessions.annotations.saved'))
      onCreated()
      setFormError(null)
      form.reset({ kind: 'note', offset_ms: 0, text: '' })
    },
    onError: (error) => {
      // Erreurs de champs du backend rattachées aux champs ; sinon bandeau.
      if (
        error instanceof ApiError &&
        attachFieldErrors(form, error, ['kind', 'offset_ms', 'text'])
      ) {
        setFormError(null)
        return
      }
      setFormError(annotationErrorMessage(error, t))
    },
  })

  const handleSubmit = (values: AnnotationFormValues) => {
    setFormError(null)
    void mutation.mutateAsync(toInput(values)).catch(() => undefined)
  }

  return (
    <Card>
      <CardContent className="space-y-4 pt-6">
        <p className="text-sm font-medium">{t('sessions.annotations.addTitle')}</p>
        {formError ? (
          <p
            role="alert"
            className="rounded-lg border border-destructive/30 bg-destructive/10 px-3 py-2 text-sm text-destructive"
          >
            {formError}
          </p>
        ) : null}
        <form
          onSubmit={form.handleSubmit(handleSubmit)}
          noValidate
          className="grid gap-3 sm:grid-cols-[1fr_200px]"
        >
          <div className="space-y-1.5">
            <label htmlFor="annotation-kind" className="text-sm font-medium">
              {t('sessions.annotations.kindLabel')}
            </label>
            <Select
              value={form.watch('kind')}
              onValueChange={(value) => form.setValue('kind', value as AnnotationKind)}
            >
              <SelectTrigger id="annotation-kind">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {ANNOTATION_KINDS.map((kind) => (
                  <SelectItem key={kind} value={kind}>
                    {t(`sessions.annotations.kinds.${kind}`)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <FieldError message={form.formState.errors.kind?.message} />
          </div>
          <div className="space-y-1.5">
            <label htmlFor="annotation-offset" className="text-sm font-medium">
              {t('sessions.annotations.offsetLabel')}
            </label>
            <Input
              id="annotation-offset"
              type="number"
              min={0}
              step={1000}
              {...form.register('offset_ms', { valueAsNumber: true })}
            />
            <FieldError message={form.formState.errors.offset_ms?.message} />
          </div>
          <div className="space-y-1.5 sm:col-span-2">
            <label htmlFor="annotation-text" className="text-sm font-medium">
              {t('sessions.annotations.textLabel')}
            </label>
            <Input
              id="annotation-text"
              placeholder={t('sessions.annotations.textPlaceholder')}
              {...form.register('text')}
            />
            <FieldError message={form.formState.errors.text?.message} />
          </div>
          <div className="sm:col-span-2">
            <Button type="submit" size="sm" disabled={mutation.isPending}>
              <Plus className="size-4" aria-hidden />
              {t('sessions.annotations.save')}
            </Button>
          </div>
        </form>
      </CardContent>
    </Card>
  )
}

interface EditAnnotationDialogProps {
  sessionId: string
  annotation: Annotation
  onClose: () => void
  onSaved: () => void
}

/** Édition d'une annotation existante : mêmes champs, valeurs pré-remplies. */
function EditAnnotationDialog({
  sessionId,
  annotation,
  onClose,
  onSaved,
}: EditAnnotationDialogProps) {
  const { t } = useTranslation()
  const [formError, setFormError] = useState<string | null>(null)

  const form = useForm<AnnotationFormValues>({
    resolver: zodResolver(buildAnnotationSchema(t)),
    defaultValues: {
      kind: annotation.kind,
      offset_ms: annotation.offset_ms,
      text: annotation.text,
    },
  })

  const mutation = useMutation({
    mutationFn: (input: AnnotationInput) => updateAnnotation(sessionId, annotation.id, input),
    onSuccess: () => {
      toast(t('sessions.annotations.saved'))
      onSaved()
      onClose()
    },
    onError: (error) => {
      if (
        error instanceof ApiError &&
        attachFieldErrors(form, error, ['kind', 'offset_ms', 'text'])
      ) {
        setFormError(null)
        return
      }
      setFormError(annotationErrorMessage(error, t))
    },
  })

  const handleSubmit = (values: AnnotationFormValues) => {
    setFormError(null)
    void mutation.mutateAsync(toInput(values)).catch(() => undefined)
  }

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) onClose()
      }}
    >
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t('sessions.annotations.editTitle')}</DialogTitle>
          <DialogDescription>{formatOffsetMs(annotation.offset_ms)}</DialogDescription>
        </DialogHeader>
        {formError ? (
          <p
            role="alert"
            className="rounded-lg border border-destructive/30 bg-destructive/10 px-3 py-2 text-sm text-destructive"
          >
            {formError}
          </p>
        ) : null}
        <form onSubmit={form.handleSubmit(handleSubmit)} noValidate className="space-y-4">
          <div className="space-y-1.5">
            <label htmlFor="edit-annotation-kind" className="text-sm font-medium">
              {t('sessions.annotations.kindLabel')}
            </label>
            <Select
              value={form.watch('kind')}
              onValueChange={(value) => form.setValue('kind', value as AnnotationKind)}
            >
              <SelectTrigger id="edit-annotation-kind">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {ANNOTATION_KINDS.map((kind) => (
                  <SelectItem key={kind} value={kind}>
                    {t(`sessions.annotations.kinds.${kind}`)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <FieldError message={form.formState.errors.kind?.message} />
          </div>
          <div className="space-y-1.5">
            <label htmlFor="edit-annotation-offset" className="text-sm font-medium">
              {t('sessions.annotations.offsetLabel')}
            </label>
            <Input
              id="edit-annotation-offset"
              type="number"
              min={0}
              step={1000}
              {...form.register('offset_ms', { valueAsNumber: true })}
            />
            <FieldError message={form.formState.errors.offset_ms?.message} />
          </div>
          <div className="space-y-1.5">
            <label htmlFor="edit-annotation-text" className="text-sm font-medium">
              {t('sessions.annotations.textLabel')}
            </label>
            <Input
              id="edit-annotation-text"
              placeholder={t('sessions.annotations.textPlaceholder')}
              {...form.register('text')}
            />
            <FieldError message={form.formState.errors.text?.message} />
          </div>
          <DialogFooter>
            <Button type="button" variant="ghost" onClick={onClose}>
              {t('sessions.annotations.cancelAction')}
            </Button>
            <Button type="submit" disabled={mutation.isPending}>
              {t('sessions.annotations.save')}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

function toInput(values: AnnotationFormValues): AnnotationInput {
  return {
    kind: values.kind,
    offset_ms: values.offset_ms,
    text: values.text.trim() || undefined,
  }
}

/** Erreur de champ rattachée par le backend (DRF) sous l'entrée correspondante. */
function FieldError({ message }: { message?: string }) {
  if (!message) return null
  return <p className="text-xs text-destructive">{message}</p>
}

interface AnnotationRowProps {
  annotation: Annotation
  canEdit: boolean
  onEdit: () => void
  onDelete: () => void
}

/** Ligne d'annotation : type, décalage formaté, texte ; un `artifact` est une zone à exclure. */
function AnnotationRow({ annotation, canEdit, onEdit, onDelete }: AnnotationRowProps) {
  const { t } = useTranslation()

  return (
    <li className="flex items-start gap-3 rounded-lg border border-border/60 bg-card px-4 py-3">
      <div className="min-w-0 flex-1 space-y-1">
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <span className="font-medium">{t(`sessions.annotations.kinds.${annotation.kind}`)}</span>
          {annotation.kind === 'artifact' ? (
            <Badge variant="warning">{t('sessions.annotations.artifactBadge')}</Badge>
          ) : null}
          <span className="text-xs tabular-nums text-muted-foreground">
            {formatOffsetMs(annotation.offset_ms)}
          </span>
        </div>
        {annotation.text ? (
          <p className="whitespace-pre-wrap break-words text-sm text-muted-foreground">
            {annotation.text}
          </p>
        ) : null}
      </div>
      {canEdit ? (
        <div className="flex shrink-0 gap-1">
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label={t('sessions.annotations.editTitle')}
            onClick={onEdit}
          >
            <Pencil className="size-4" aria-hidden />
          </Button>
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label={t('sessions.annotations.deleteTitle')}
            onClick={onDelete}
          >
            <Trash2 className="size-4" aria-hidden />
          </Button>
        </div>
      ) : null}
    </li>
  )
}
