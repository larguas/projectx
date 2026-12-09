import { useState } from 'react'
import type { TFunction } from 'i18next'
import { toast } from 'sonner'
import { useTranslation } from 'react-i18next'
import { useQueryClient } from '@tanstack/react-query'

import { ApiError } from '@/api/client'
import { queryKeys } from '@/api/queryKeys'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'

import { authErrorMessage } from '@/features/authentication/authErrors'

import { deleteSetup, type SensorSetup } from './setupApi'

/**
 * Codes d'erreurs stables du backend pour `DELETE /setups/{id}/` → messages
 * dédiés (jamais de message brut) : gel séance, versions enfants, calibrations.
 */
function deleteErrorMessage(error: unknown, t: TFunction): string {
  if (error instanceof ApiError) {
    switch (error.code) {
      case 'setup_frozen':
        return t('setups.errors.deleteFrozen')
      case 'has_newer_version':
        return t('setups.errors.deleteNewerVersion')
      case 'has_calibrations':
        return t('setups.errors.deleteCalibrations')
      case 'forbidden':
        return t('setups.errors.forbidden')
    }
  }
  return authErrorMessage(error, {
    network: t('auth.errors.network'),
    fallback: t('auth.errors.server'),
  })
}

/**
 * Confirmation avant suppression d'un placement (F09) : le backend reste
 * l'autorité — les refus 409 (`setup_frozen`, `has_newer_version`,
 * `has_calibrations`) sont mappés en messages dédiés affichés dans le
 * dialogue. Succès : toast, invalidation du cache `setups`, puis notification
 * du parent (retour à la liste).
 */
export function SetupDeleteDialog({
  open,
  onOpenChange,
  setup,
  onDeleted,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  setup: SensorSetup | null
  onDeleted: () => void
}) {
  const { t } = useTranslation()
  const queryClient = useQueryClient()
  const [error, setError] = useState<string | null>(null)
  const [submitting, setSubmitting] = useState(false)

  const handleOpenChange = (next: boolean) => {
    if (!next) setError(null)
    onOpenChange(next)
  }

  const confirm = async () => {
    if (!setup || submitting) return
    setSubmitting(true)
    setError(null)
    try {
      await deleteSetup(setup.id)
      toast(t('setups.deleted'))
      handleOpenChange(false)
      void queryClient.invalidateQueries({ queryKey: queryKeys.setups.all })
      onDeleted()
    } catch (caught) {
      setError(deleteErrorMessage(caught, t))
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>{t('setups.deleteTitle')}</DialogTitle>
          <DialogDescription>
            {setup
              ? t('setups.deleteDescription', { name: setup.name, version: setup.version })
              : ''}
          </DialogDescription>
        </DialogHeader>
        {error ? (
          <p
            role="alert"
            className="rounded-lg border border-destructive/30 bg-destructive/10 px-3 py-2 text-sm text-destructive"
          >
            {error}
          </p>
        ) : null}
        <DialogFooter>
          <Button variant="ghost" onClick={() => handleOpenChange(false)} disabled={submitting}>
            {t('common.close')}
          </Button>
          <Button variant="destructive" onClick={() => void confirm()} disabled={submitting}>
            {submitting ? t('setups.deleting') : t('setups.deleteAction')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
