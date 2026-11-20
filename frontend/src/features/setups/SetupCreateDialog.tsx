import { useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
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
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group'
import { Textarea } from '@/components/ui/textarea'

import { listDevices } from '@/features/devices/deviceApi'
import { authErrorMessage } from '@/features/authentication/authErrors'

import {
  ChannelRowsEditor,
  emptyChannelRow,
  validateChannelRows,
  type ChannelRowState,
} from './ChannelRowsEditor'
import { createSetup, replaceChannels, type DetailLevel } from './setupApi'

interface SetupFormValues {
  name: string
  notes: string
  level: DetailLevel
}

const LEVELS: readonly DetailLevel[] = ['simple', 'detailed']

function buildSchema(t: TFunction) {
  return z.object({
    // Même règle que le backend (`CreateSetupSerializer` : `name`, max 200).
    name: z
      .string()
      .trim()
      .min(1, t('setups.errors.nameRequired'))
      .max(200, t('setups.errors.nameInvalid')),
    notes: z.string(),
    level: z.enum(LEVELS),
  })
}

/** Codes d'erreurs stables du backend → messages dédiés (jamais de message brut). */
function formErrorMessage(error: unknown, t: TFunction): string {
  if (error instanceof ApiError) {
    switch (error.code) {
      case 'name_taken':
        return t('setups.errors.nameTaken')
      case 'forbidden':
        return t('setups.errors.forbidden')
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
 * Assistant de création d'un placement (F09) : nom + niveau → canaux (un par
 * ligne). « Déclarer un placement simple » tient en une étape courte ; le mode
 * détaillé ajoute les champs de position et la photo. L'envoi crée le setup
 * (`POST /setups/`) puis remplace ses canaux (`PUT .../channels/`).
 */
export function SetupCreateDialog({
  open,
  onOpenChange,
  athleteId,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  /** ID du sportif destinataire (athlète actif). */
  athleteId: string
}) {
  const { t } = useTranslation()
  const queryClient = useQueryClient()

  const [rows, setRows] = useState<ChannelRowState[]>([emptyChannelRow()])
  const [rowErrors, setRowErrors] = useState<Record<string, { fields: Record<string, string> }>>({})
  const [formError, setFormError] = useState<string | null>(null)
  const [submitting, setSubmitting] = useState(false)

  // Capteurs visibles pour le sélecteur de chaque ligne (première page).
  const { data: devicesPage } = useQuery({
    queryKey: queryKeys.devices.list(1),
    queryFn: () => listDevices(1),
  })

  const form = useForm<SetupFormValues>({
    resolver: zodResolver(buildSchema(t)),
    defaultValues: { name: '', notes: '', level: 'simple' },
  })

  // À la fermeture : remise à zéro complète (lignes comprises).
  const handleOpenChange = (next: boolean) => {
    if (!next) {
      form.reset()
      setRows([emptyChannelRow()])
      setRowErrors({})
      setFormError(null)
    }
    onOpenChange(next)
  }

  const onSubmit = async (values: SetupFormValues) => {
    if (submitting) return // Protection contre le double envoi.
    const errors = validateChannelRows(rows, t)
    setRowErrors(errors)
    if (Object.keys(errors).length > 0) return

    setSubmitting(true)
    setFormError(null)
    try {
      const setup = await createSetup({
        name: values.name.trim(),
        athlete: athleteId,
        // Le schéma généré déclare `notes` requis (défaut backend : chaîne vide).
        notes: values.notes.trim(),
      })
      await replaceChannels(
        setup.id,
        rows.map((row) => ({
          device: row.device === '' ? null : row.device,
          channel_id: Number(row.channel_id),
          muscle: row.muscle,
          side: row.side,
          position_note:
            values.level === 'detailed' ? row.position_note.trim() || undefined : undefined,
          inter_electrode_distance_mm:
            values.level === 'detailed' && row.inter_electrode_distance_mm.trim() !== ''
              ? Number(row.inter_electrode_distance_mm)
              : undefined,
          skin_prep_done: values.level === 'detailed' ? row.skin_prep_done || null : undefined,
          photo: values.level === 'detailed' ? row.photo : null,
        })),
      )
      toast(t('setups.created'))
      handleOpenChange(false)
      void queryClient.invalidateQueries({ queryKey: queryKeys.setups.all })
    } catch (error) {
      setFormError(formErrorMessage(error, t))
    } finally {
      setSubmitting(false)
    }
  }

  const level = form.watch('level')

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="max-w-2xl">
        <DialogHeader>
          <DialogTitle>{t('setups.createTitle')}</DialogTitle>
          <DialogDescription>{t('setups.createDescription')}</DialogDescription>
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
            <label htmlFor="setup-name" className="text-sm font-medium">
              {t('setups.form.nameLabel')}
            </label>
            <Input
              id="setup-name"
              placeholder={t('setups.form.namePlaceholder')}
              {...form.register('name')}
            />
            {form.formState.errors.name ? (
              <p role="alert" className="text-sm text-destructive">
                {form.formState.errors.name.message}
              </p>
            ) : null}
          </div>

          <fieldset className="space-y-2">
            <legend className="text-sm font-medium">{t('setups.form.levelLabel')}</legend>
            <RadioGroup
              value={level}
              onValueChange={(value) => form.setValue('level', value as DetailLevel)}
              aria-label={t('setups.form.levelLabel')}
            >
              {LEVELS.map((value) => (
                <div
                  key={value}
                  className="flex items-start gap-3 rounded-lg border border-border/60 p-3"
                >
                  <RadioGroupItem value={value} id={`setup-level-${value}`} />
                  <label htmlFor={`setup-level-${value}`} className="cursor-pointer space-y-0.5">
                    <span className="text-sm font-medium">{t(`setups.levels.${value}`)}</span>
                    <span className="block text-xs text-muted-foreground">
                      {t(`setups.levelsDescriptions.${value}`)}
                    </span>
                  </label>
                </div>
              ))}
            </RadioGroup>
          </fieldset>

          <div className="space-y-3">
            <span className="text-sm font-medium">{t('setups.form.channelsLabel')}</span>
            <ChannelRowsEditor
              rows={rows}
              onChange={(next) => {
                setRows(next)
                // Les erreurs des lignes supprimées sont purgées.
                setRowErrors((current) =>
                  Object.fromEntries(
                    Object.entries(current).filter(([key]) => next.some((row) => row.key === key)),
                  ),
                )
              }}
              detailed={level === 'detailed'}
              devices={devicesPage?.results ?? null}
              errors={rowErrors}
            />
          </div>

          <div className="space-y-1.5">
            <label htmlFor="setup-notes" className="text-sm font-medium">
              {t('setups.form.notesLabel')}
            </label>
            <Textarea
              id="setup-notes"
              placeholder={t('setups.form.notesPlaceholder')}
              rows={2}
              {...form.register('notes')}
            />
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
              {submitting ? t('setups.submitting') : t('setups.create')}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
