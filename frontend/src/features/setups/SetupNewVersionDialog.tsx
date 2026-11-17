import { useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { useTranslation } from 'react-i18next'

import { ApiError } from '@/api/client'
import { queryKeys } from '@/api/queryKeys'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'

import { authErrorMessage } from '@/features/authentication/authErrors'

import { createNewVersion, type SensorSetup } from './setupApi'

/**
 * « Nouvelle version » (F09) : crée la version n+1 du setup — copie complète
 * des canaux, modifiable jusqu'à sa première utilisation. Fonctionne aussi sur
 * un setup figé (utilisé par une séance). La case « placement inchangé »
 * rattache les calibrations à la nouvelle version : une MVC ne reste valable
 * que pour le même placement physique.
 */
export function SetupNewVersionDialog({
  open,
  onOpenChange,
  setup,
  onCreated,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  setup: SensorSetup | null
  /** Callback avec l'ID de la nouvelle version (navigation vers son détail). */
  onCreated: (newSetupId: string) => void
}) {
  const { t } = useTranslation()
  const queryClient = useQueryClient()
  const [placementUnchanged, setPlacementUnchanged] = useState(false)
  const [formError, setFormError] = useState<string | null>(null)
  const [submitting, setSubmitting] = useState(false)

  const handleOpenChange = (next: boolean) => {
    if (!next) {
      setPlacementUnchanged(false)
      setFormError(null)
    }
    onOpenChange(next)
  }

  const onSubmit = async () => {
    if (!setup || submitting) return
    setSubmitting(true)
    setFormError(null)
    try {
      const created = await createNewVersion(setup.id, placementUnchanged)
      toast(t('setups.newVersionCreated', { version: created.version }))
      handleOpenChange(false)
      void queryClient.invalidateQueries({ queryKey: queryKeys.setups.all })
      onCreated(created.id)
    } catch (error) {
      if (error instanceof ApiError && error.code === 'forbidden') {
        setFormError(t('setups.errors.forbidden'))
      } else {
        setFormError(
          authErrorMessage(error, {
            network: t('auth.errors.network'),
            fallback: t('auth.errors.server'),
          }),
        )
      }
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>{t('setups.newVersionTitle')}</DialogTitle>
          <DialogDescription>{t('setups.newVersionDescription')}</DialogDescription>
        </DialogHeader>

        {formError ? (
          <p
            role="alert"
            className="rounded-lg border border-destructive/30 bg-destructive/10 px-3 py-2 text-sm text-destructive"
          >
            {formError}
          </p>
        ) : null}

        <div className="space-y-2 rounded-xl border border-border/60 bg-muted/30 p-4">
          <label htmlFor="new-version-unchanged" className="flex cursor-pointer items-start gap-3">
            <Checkbox
              id="new-version-unchanged"
              checked={placementUnchanged}
              onCheckedChange={(checked) => setPlacementUnchanged(checked === true)}
              className="mt-0.5"
            />
            <span>
              <span className="block text-sm font-medium">{t('setups.newVersionUnchanged')}</span>
              <span className="block text-xs text-muted-foreground">
                {t('setups.newVersionUnchangedHint')}
              </span>
            </span>
          </label>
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
          <Button onClick={() => void onSubmit()} disabled={submitting}>
            {submitting ? t('setups.newVersionSubmitting') : t('setups.newVersionCreate')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
