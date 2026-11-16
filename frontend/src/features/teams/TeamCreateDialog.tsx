import { useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { zodResolver } from '@hookform/resolvers/zod'
import type { TFunction } from 'i18next'
import { toast } from 'sonner'
import { useTranslation } from 'react-i18next'
import { useForm } from 'react-hook-form'
import { z } from 'zod'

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
import { authErrorMessage } from '@/features/authentication/authErrors'

import { createTeam } from './teamApi'

interface TeamFormValues {
  name: string
}

function buildSchema(t: TFunction) {
  return z.object({
    // Même règle que le backend (`CreateTeamSerializer` : `name`, min 2).
    name: z.string().min(2, t('teams.errors.nameInvalid')),
  })
}

/** Codes d'erreurs stables du backend → messages dédiés (jamais de message brut). */
function createErrorMessage(error: unknown, t: TFunction): string {
  if (error instanceof ApiError) {
    switch (error.code) {
      case 'validation':
        return t('teams.errors.nameInvalid')
      case 'forbidden':
        return t('teams.errors.forbidden')
    }
  }
  return authErrorMessage(error, {
    network: t('auth.errors.network'),
    fallback: t('auth.errors.server'),
  })
}

/**
 * Création d'une équipe (F07) : un seul champ (nom), le compte connecté devient
 * propriétaire. Le backend reste l'autorité (`validation` 400, `forbidden` 403).
 */
export function TeamCreateDialog({
  open,
  onOpenChange,
  onCreated,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  /** Callback après création réussie (ex. : sélectionner la nouvelle équipe). */
  onCreated?: (teamId: string) => void
}) {
  const { t } = useTranslation()
  const queryClient = useQueryClient()

  const [formError, setFormError] = useState<string | null>(null)
  const [submitting, setSubmitting] = useState(false)

  const form = useForm<TeamFormValues>({
    resolver: zodResolver(buildSchema(t)),
    defaultValues: { name: '' },
  })

  // À la fermeture : état propre pour la prochaine ouverture.
  const handleOpenChange = (next: boolean) => {
    if (!next) {
      form.reset()
      setFormError(null)
    }
    onOpenChange(next)
  }

  const onSubmit = async (values: TeamFormValues) => {
    if (submitting) return // Protection contre le double envoi.
    setSubmitting(true)
    setFormError(null)
    try {
      const team = await createTeam({ name: values.name.trim() })
      toast(t('teams.created'))
      handleOpenChange(false)
      onCreated?.(team.id)
      void queryClient.invalidateQueries({ queryKey: queryKeys.teams.all })
    } catch (error) {
      setFormError(createErrorMessage(error, t))
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t('teams.createTitle')}</DialogTitle>
          <DialogDescription>{t('teams.createDescription')}</DialogDescription>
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
            <label htmlFor="team-name" className="text-sm font-medium">
              {t('teams.form.nameLabel')}
            </label>
            <Input
              id="team-name"
              placeholder={t('teams.form.namePlaceholder')}
              {...form.register('name')}
            />
            {form.formState.errors.name ? (
              <p role="alert" className="text-sm text-destructive">
                {form.formState.errors.name.message}
              </p>
            ) : null}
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
              {submitting ? t('teams.submitting') : t('teams.submit')}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
