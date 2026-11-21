import * as React from 'react'
import { zodResolver } from '@hookform/resolvers/zod'
import type { TFunction } from 'i18next'
import { toast } from 'sonner'
import { useTranslation } from 'react-i18next'
import { useForm } from 'react-hook-form'
import { z } from 'zod'

import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'

import { authErrorMessage } from '@/features/authentication/authErrors'

import { useReprocess } from '../hooks'
import { DEFAULT_MVC_WINDOW_MS, type ReprocessFormValues } from '../types'

function buildSchema(t: TFunction) {
  return z.object({
    // `valueAsNumber` renvoie `NaN` sur champ vide → message « requis » (zod v4).
    mvcWindowMs: z
      .number({ error: t('analytics.reprocess.errors.mvcWindowRequired') })
      .int(t('analytics.reprocess.errors.mvcWindowInt'))
      .min(100, t('analytics.reprocess.errors.mvcWindowMin'))
      .max(2000, t('analytics.reprocess.errors.mvcWindowMax')),
  })
}

interface ReprocessDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  /** Séance à retraiter (`POST /sessions/{id}/analytics/runs/`). */
  sessionId: string
  /** Appelé avec l'id du nouveau run après un lancement réussi (l'onglet bascule dessus). */
  onLaunched?: (runId: string) => void
}

/**
 * Relance du traitement d'une séance (F11) : fenêtre glissante MVC en ms
 * (100–2000, défaut 500). La conversion `ms → s` est faite par `useReprocess`
 * (payload `{ calibration: { window_s } }`) ; le composant reste agnostique de
 * l'unité attendue par le backend.
 */
export function ReprocessDialog({
  open,
  onOpenChange,
  sessionId,
  onLaunched,
}: ReprocessDialogProps) {
  const { t } = useTranslation()
  const [formError, setFormError] = React.useState<string | null>(null)

  const form = useForm<ReprocessFormValues>({
    resolver: zodResolver(buildSchema(t)),
    defaultValues: { mvcWindowMs: DEFAULT_MVC_WINDOW_MS },
  })

  // À la fermeture : remise à zéro complète (valeur par défaut, erreurs purgées).
  const handleOpenChange = (next: boolean) => {
    if (!next) {
      form.reset()
      setFormError(null)
    }
    onOpenChange(next)
  }

  const mutation = useReprocess(sessionId, (runId) => {
    toast(t('analytics.reprocess.success'))
    handleOpenChange(false)
    onLaunched?.(runId)
  })

  const submitting = mutation.isPending

  const onSubmit = (values: ReprocessFormValues) => {
    if (submitting) return // Protection contre le double envoi.
    setFormError(null)
    mutation.mutate(values, {
      onError: (error) =>
        setFormError(
          authErrorMessage(error, {
            network: t('auth.errors.network'),
            fallback: t('auth.errors.server'),
          }),
        ),
    })
  }

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent data-testid="analytics-reprocess-dialog" className="max-w-md">
        <DialogHeader>
          <DialogTitle>{t('analytics.reprocess.title')}</DialogTitle>
          <DialogDescription>{t('analytics.reprocess.description')}</DialogDescription>
        </DialogHeader>

        <form onSubmit={form.handleSubmit(onSubmit)} noValidate className="space-y-5">
          {formError ? (
            <p
              role="alert"
              className="rounded-lg border border-destructive/30 bg-destructive/10 px-3 py-2 text-sm text-destructive"
            >
              {formError}
            </p>
          ) : null}

          <div className="space-y-1.5">
            <label htmlFor="reprocess-mvc-window" className="text-sm font-medium">
              {t('analytics.reprocess.mvcWindowLabel')}
            </label>
            <Input
              id="reprocess-mvc-window"
              type="number"
              inputMode="numeric"
              min={100}
              max={2000}
              step={1}
              {...form.register('mvcWindowMs', { valueAsNumber: true })}
            />
            {form.formState.errors.mvcWindowMs ? (
              <p role="alert" className="text-sm text-destructive">
                {form.formState.errors.mvcWindowMs.message}
              </p>
            ) : null}
            <p className="text-xs text-muted-foreground">
              {t('analytics.reprocess.mvcWindowDescription')}
            </p>
          </div>

          <DialogFooter>
            <Button
              type="button"
              variant="ghost"
              onClick={() => handleOpenChange(false)}
              disabled={submitting}
            >
              {t('common.close')}
            </Button>
            <Button type="submit" disabled={submitting}>
              {submitting ? t('analytics.reprocess.submitting') : t('analytics.reprocess.submit')}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
