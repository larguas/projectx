import { useEffect, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { useTranslation } from 'react-i18next'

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
import { listDevices } from '@/features/devices/deviceApi'

import {
  channelRowFrom,
  ChannelRowsEditor,
  validateChannelRows,
  type ChannelRowState,
} from './ChannelRowsEditor'
import { replaceChannels, type SensorSetup, type SetupChannel } from './setupApi'

/** Un canal porte-t-il un champ détaillé ? (pré-remplit le mode du formulaire). */
function hasDetailedFields(channel: SetupChannel): boolean {
  return (
    channel.position_note !== '' ||
    channel.inter_electrode_distance_mm !== null ||
    channel.skin_prep_done !== null ||
    channel.photo !== null
  )
}

/**
 * Remplacement des canaux d'un setup non figé (F09) : la liste envoyée est
 * COMPLÈTE — le backend remplace atomiquement les canaux existants et recalcule
 * le niveau de détail. Sur un setup utilisé, l'endpoint refuse (409) : on
 * oriente vers « Nouvelle version ».
 */
export function SetupChannelsDialog({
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
  const [rows, setRows] = useState<ChannelRowState[]>([])
  const [rowErrors, setRowErrors] = useState<Record<string, { fields: Record<string, string> }>>({})
  const [detailed, setDetailed] = useState(false)
  const [formError, setFormError] = useState<string | null>(null)
  const [submitting, setSubmitting] = useState(false)

  // Capteurs visibles pour le sélecteur de chaque ligne (première page).
  const { data: devicesPage } = useQuery({
    queryKey: queryKeys.devices.list(1),
    queryFn: () => listDevices(1),
  })

  const handleOpenChange = (next: boolean) => {
    onOpenChange(next)
  }

  // Pré-remplit à l'ouverture : `open` est piloté par le parent, Radix n'appelle
  // pas `onOpenChange` quand la prop change (uniquement sur interaction). Le mode
  // détaillé est forcé si un canal porte déjà un champ détaillé (sinon on
  // perdrait l'information à l'enregistrement).
  useEffect(() => {
    if (open && setup) {
      setRows(setup.channels.map((channel) => channelRowFrom(channel)))
      setDetailed(setup.detail_level === 'detailed' || setup.channels.some(hasDetailedFields))
    } else if (!open) {
      setRows([])
      setRowErrors({})
      setFormError(null)
    }
  }, [open, setup])

  const onSubmit = async () => {
    if (!setup || submitting) return
    const errors = validateChannelRows(rows, t)
    setRowErrors(errors)
    if (Object.keys(errors).length > 0) return

    setSubmitting(true)
    setFormError(null)
    try {
      await replaceChannels(
        setup.id,
        rows.map((row) => ({
          device: row.device === '' ? null : row.device,
          channel_id: Number(row.channel_id),
          muscle: row.muscle,
          side: row.side,
          // Géométrie du placement visuel : conservée telle quelle (le
          // remplacement est ATOMIQUE — l'omettre perdrait la position).
          position_x: row.position_x,
          position_y: row.position_y,
          body_view: row.body_view,
          position_note: detailed ? row.position_note.trim() || undefined : undefined,
          inter_electrode_distance_mm:
            detailed && row.inter_electrode_distance_mm.trim() !== ''
              ? Number(row.inter_electrode_distance_mm)
              : undefined,
          skin_prep_done: detailed ? row.skin_prep_done || null : undefined,
          photo: detailed ? row.photo : null,
        })),
      )
      toast(t('setups.channelsUpdated'))
      handleOpenChange(false)
      void queryClient.invalidateQueries({ queryKey: queryKeys.setups.all })
    } catch (error) {
      if (error instanceof ApiError && error.code === 'setup_frozen') {
        setFormError(t('setups.errors.frozen'))
      } else if (error instanceof ApiError && error.code === 'forbidden') {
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
      <DialogContent className="max-w-2xl">
        <DialogHeader>
          <DialogTitle>{t('setups.channelsTitle')}</DialogTitle>
          <DialogDescription>{t('setups.channelsDescription')}</DialogDescription>
        </DialogHeader>

        {formError ? (
          <p
            role="alert"
            className="rounded-lg border border-destructive/30 bg-destructive/10 px-3 py-2 text-sm text-destructive"
          >
            {formError}
          </p>
        ) : null}

        <div className="space-y-3">
          <ChannelRowsEditor
            rows={rows}
            onChange={(next) => {
              setRows(next)
              setRowErrors((current) =>
                Object.fromEntries(
                  Object.entries(current).filter(([key]) => next.some((row) => row.key === key)),
                ),
              )
            }}
            detailed={detailed}
            devices={devicesPage?.results ?? null}
            errors={rowErrors}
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
          <Button onClick={() => void onSubmit()} disabled={submitting || rows.length === 0}>
            {submitting ? t('setups.saving') : t('setups.channelsSave')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
