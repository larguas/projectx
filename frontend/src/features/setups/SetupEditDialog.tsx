import { useEffect, useState } from 'react'
import { zodResolver } from '@hookform/resolvers/zod'
import type { TFunction } from 'i18next'
import { toast } from 'sonner'
import { useTranslation } from 'react-i18next'
import { useForm } from 'react-hook-form'
import { z } from 'zod'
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
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'

import { authErrorMessage } from '@/features/authentication/authErrors'

import { updateSetup, type SensorSetup } from './setupApi'

interface SetupEditValues {
  name: string
  notes: string
}

function buildSchema(t: TFunction) {
  return z.object({
    // Seuls `name`/`notes` sont modifiables (contrat `UpdateSetupSerializer`).
    name: z
      .string()
      .trim()
      .min(1, t('setups.errors.nameRequired'))
      .max(200, t('setups.errors.nameInvalid')),
    notes: z.string(),
  })
}

/** Codes d'erreurs stables du backend → messages dédiés (jamais de message brut). */
function formErrorMessage(error: unknown, t: TFunction): string {
  if (error instanceof ApiError) {
    switch (error.code) {
      case 'setup_frozen':
        return t('setups.errors.frozen')
      case 'forbidden':
        return t('setups.errors.forbidden')
      case 'name_taken':
        return t('setups.errors.nameTaken')
      case 'validation':
        return t('setups.errors.validation')
    }
  }
  return authErrorMessage(error, {
    network: t('auth.errors.network'),
    fallback: t('auth.errors.server'),
  })
}

/**
 * Édition d'un setup non figé (F09) : `name` et `notes` uniquement — les canaux
 * se modifient via le remplacement dédié, et un setup utilisé est refusé en
 * service (`setup_frozen`, 409).
 */
export function SetupEditDialog({
  open,
  onOpenChange,
  setup,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  setup: SensorSetup | null
}) {
  const { t } = useTranslation()
  const queryClient = useQueryClient()
  const [formError, setFormError] = useState<string | null>(null)
  const [submitting, setSubmitting] = useState(false)

  const form = useForm<SetupEditValues>({
    resolver: zodResolver(buildSchema(t)),
    defaultValues: { name: '', notes: '' },
  })

  const handleOpenChange = (next: boolean) => {
    onOpenChange(next)
  }

  // Pré-remplit à l'ouverture : `open` est piloté par le parent, Radix n'appelle
  // pas `onOpenChange` quand la prop change (uniquement sur interaction).
  useEffect(() => {
    if (open && setup) {
      form.reset({ name: setup.name, notes: setup.notes })
      setFormError(null)
    } else if (!open) {
      form.reset()
      setFormError(null)
    }
  }, [open, setup, form])

  const onSubmit = async (values: SetupEditValues) => {
    if (!setup || submitting) return
    setSubmitting(true)
    setFormError(null)
    try {
      await updateSetup(setup.id, { name: values.name.trim(), notes: values.notes.trim() })
      toast(t('setups.updated'))
      handleOpenChange(false)
      void queryClient.invalidateQueries({ queryKey: queryKeys.setups.all })
    } catch (error) {
      setFormError(formErrorMessage(error, t))
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>{t('setups.editTitle')}</DialogTitle>
          <DialogDescription>{t('setups.editDescription')}</DialogDescription>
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
            <label htmlFor="setup-edit-name" className="text-sm font-medium">
              {t('setups.form.nameLabel')}
            </label>
            <Input id="setup-edit-name" {...form.register('name')} />
            {form.formState.errors.name ? (
              <p role="alert" className="text-sm text-destructive">
                {form.formState.errors.name.message}
              </p>
            ) : null}
          </div>

          <div className="space-y-1.5">
            <label htmlFor="setup-edit-notes" className="text-sm font-medium">
              {t('setups.form.notesLabel')}
            </label>
            <Textarea id="setup-edit-notes" rows={3} {...form.register('notes')} />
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
              {submitting ? t('setups.saving') : t('setups.save')}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
