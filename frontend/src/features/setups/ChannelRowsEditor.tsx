import { useMemo } from 'react'
import type { TFunction } from 'i18next'
import { Plus, Trash2 } from 'lucide-react'
import { useTranslation } from 'react-i18next'

import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Input } from '@/components/ui/input'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'

import type { Device } from '@/features/devices/deviceApi'
import { useMuscleCatalog } from '@/features/exercises/useMuscleCatalog'

import { MuscleSelect } from './MuscleSelect'
import { PlacementGuideCard } from './PlacementGuideCard'
import type { Side } from './setupApi'

/** Limites des photos de placement (contrat backend : JPEG/PNG/WebP, 5 Mo max). */
export const PHOTO_MAX_BYTES = 5 * 1024 * 1024
export const PHOTO_ACCEPT = 'image/jpeg,image/png,image/webp'

const NO_DEVICE = 'none'

/** État d'une ligne de canal (valeurs brutes ; parsing à l'envoi). */
export interface ChannelRowState {
  key: string
  /** UUID du capteur, ou `''` pour un placement sans capteur précis. */
  device: string
  channel_id: string
  muscle: string
  side: Side
  /**
   * Géométrie du placement visuel (ratios 0..1 du schéma + vue) : champ de
   * PASSERELLE — non éditable ici (le placement visuel est l'éditeur dédié),
   * mais conservé pour ne pas la perdre au remplacement des canaux d'un setup.
   */
  position_x: number | null
  position_y: number | null
  body_view: 'front' | 'back' | null
  position_note: string
  inter_electrode_distance_mm: string
  skin_prep_done: boolean
  photo: File | null
}

let rowSeq = 0

/** Nouvelle ligne vide (côté `na` par défaut, comme le backend). */
export function emptyChannelRow(): ChannelRowState {
  rowSeq += 1
  return {
    key: `row-${Date.now()}-${rowSeq}`,
    device: '',
    channel_id: '1',
    muscle: '',
    side: 'na',
    position_x: null,
    position_y: null,
    body_view: null,
    position_note: '',
    inter_electrode_distance_mm: '',
    skin_prep_done: false,
    photo: null,
  }
}

/** Pré-remplit une ligne depuis un canal existant (édition des canaux). */
export function channelRowFrom(channel: {
  device: { id: string } | null
  channel_id: number
  muscle: { id: string }
  side: Side
  position_x?: number | null
  position_y?: number | null
  body_view?: 'front' | 'back' | null
  position_note?: string
  inter_electrode_distance_mm?: number | null
  skin_prep_done?: boolean | null
}): ChannelRowState {
  const row = emptyChannelRow()
  return {
    ...row,
    device: channel.device?.id ?? '',
    channel_id: String(channel.channel_id),
    muscle: channel.muscle.id,
    side: channel.side,
    position_x: channel.position_x ?? null,
    position_y: channel.position_y ?? null,
    body_view: channel.body_view ?? null,
    position_note: channel.position_note ?? '',
    inter_electrode_distance_mm:
      channel.inter_electrode_distance_mm === null ||
      channel.inter_electrode_distance_mm === undefined
        ? ''
        : String(channel.inter_electrode_distance_mm),
    skin_prep_done: channel.skin_prep_done === true,
  }
}

export interface ChannelRowError {
  /** Messages par champ de la ligne (`muscle`, `channel_id`, `photo`…). */
  fields: Record<string, string>
}

/**
 * Validation client des lignes avant envoi (format d'entrée — le backend reste
 * l'autorité : doublons `(device, canal)`, limites photo…). Renvoie les erreurs
 * par ligne, indexées par `key` ; vide si tout est valide.
 */
export function validateChannelRows(
  rows: readonly ChannelRowState[],
  t: TFunction,
): Record<string, ChannelRowError> {
  const errors: Record<string, ChannelRowError> = {}
  const seenPairs = new Set<string>()

  for (const row of rows) {
    const fields: Record<string, string> = {}
    if (row.muscle === '') fields.muscle = t('setups.errors.channelMuscleRequired')

    const channelNum = Number(row.channel_id)
    if (!Number.isInteger(channelNum) || channelNum < 1) {
      fields.channel_id = t('setups.errors.channelIdInvalid')
    }

    const pairKey = `${row.device === '' ? 'none' : row.device}:${channelNum}`
    if (seenPairs.has(pairKey)) {
      fields.channel_id = t('setups.errors.channelDuplicate')
    }
    seenPairs.add(pairKey)

    if (row.inter_electrode_distance_mm.trim() !== '') {
      const distance = Number(row.inter_electrode_distance_mm)
      if (!Number.isFinite(distance) || distance <= 0) {
        fields.inter_electrode_distance_mm = t('setups.errors.distanceInvalid')
      }
    }

    if (row.photo !== null && row.photo.size > PHOTO_MAX_BYTES) {
      fields.photo = t('setups.errors.photoTooLarge')
    }

    if (Object.keys(fields).length > 0) errors[row.key] = { fields }
  }
  return errors
}

export interface ChannelRowsEditorProps {
  rows: ChannelRowState[]
  onChange: (rows: ChannelRowState[]) => void
  /** Mode détaillé : affiche les champs optionnels (position, distance, peau, photo). */
  detailed: boolean
  /** Capteurs visibles pour le sélecteur (`''` = sans capteur précis). */
  devices: Device[] | null
  errors?: Record<string, ChannelRowError>
}

/**
 * Lignes de canaux d'un placement (F09) : un canal par ligne — capteur optionnel,
 * numéro de canal, muscle, côté ; en mode détaillé les champs de position et la
 * photo. Composant contrôlé, partagé entre l'assistant de création et l'édition
 * des canaux d'un setup existant.
 */
export function ChannelRowsEditor({
  rows,
  onChange,
  detailed,
  devices,
  errors,
}: ChannelRowsEditorProps) {
  const { t } = useTranslation()
  const { data: catalog } = useMuscleCatalog()

  // Noms des muscles pour l'en-tête du guide compact (catalogue partagé F08).
  const muscleNameById = useMemo(() => {
    const map = new Map<string, string>()
    for (const muscle of catalog?.muscles ?? []) map.set(muscle.id, muscle.name)
    return map
  }, [catalog])

  const updateRow = (key: string, patch: Partial<ChannelRowState>) => {
    onChange(rows.map((row) => (row.key === key ? { ...row, ...patch } : row)))
  }

  const removeRow = (key: string) => {
    onChange(rows.filter((row) => row.key !== key))
  }

  return (
    <div className="space-y-4">
      {rows.map((row, index) => {
        const rowError = errors?.[row.key]
        return (
          <section
            key={row.key}
            aria-label={t('setups.form.channelLabel', { number: index + 1 })}
            className="rounded-xl border border-border/70 bg-muted/30 p-4"
          >
            <div className="mb-3 flex items-center justify-between">
              <h4 className="text-sm font-medium">
                {t('setups.form.channelLabel', { number: index + 1 })}
              </h4>
              {rows.length > 1 ? (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => removeRow(row.key)}
                  className="text-muted-foreground hover:text-destructive"
                >
                  <Trash2 className="size-4" aria-hidden />
                  {t('setups.form.removeChannel')}
                </Button>
              ) : null}
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <label htmlFor={`channel-device-${row.key}`} className="text-sm font-medium">
                  {t('setups.form.deviceLabel')}
                </label>
                <Select
                  value={row.device === '' ? NO_DEVICE : row.device}
                  onValueChange={(value) =>
                    updateRow(row.key, { device: value === NO_DEVICE ? '' : value })
                  }
                >
                  <SelectTrigger id={`channel-device-${row.key}`}>
                    <SelectValue placeholder={t('setups.form.devicePlaceholder')} />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value={NO_DEVICE}>{t('setups.form.deviceNone')}</SelectItem>
                    {(devices ?? []).map((device) => (
                      <SelectItem key={device.id} value={device.id}>
                        {device.name || device.serial_number}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              <div className="space-y-1.5">
                <label htmlFor={`channel-id-${row.key}`} className="text-sm font-medium">
                  {t('setups.form.channelIdLabel')}
                </label>
                <Input
                  id={`channel-id-${row.key}`}
                  type="number"
                  min={1}
                  step={1}
                  value={row.channel_id}
                  onChange={(event) => updateRow(row.key, { channel_id: event.target.value })}
                />
              </div>

              <div className="space-y-1.5">
                <label htmlFor={`channel-muscle-${row.key}`} className="text-sm font-medium">
                  {t('setups.form.muscleLabel')}
                </label>
                <MuscleSelect
                  id={`channel-muscle-${row.key}`}
                  value={row.muscle}
                  onChange={(muscle) => updateRow(row.key, { muscle })}
                />
              </div>

              <div className="space-y-1.5">
                <label htmlFor={`channel-side-${row.key}`} className="text-sm font-medium">
                  {t('setups.form.sideLabel')}
                </label>
                <Select
                  value={row.side}
                  onValueChange={(value) => updateRow(row.key, { side: value as Side })}
                >
                  <SelectTrigger id={`channel-side-${row.key}`}>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="left">{t('setups.sides.left')}</SelectItem>
                    <SelectItem value="right">{t('setups.sides.right')}</SelectItem>
                    <SelectItem value="na">{t('setups.sides.na')}</SelectItem>
                  </SelectContent>
                </Select>
              </div>

              {detailed ? (
                <>
                  <div className="space-y-1.5 sm:col-span-2">
                    <label htmlFor={`channel-note-${row.key}`} className="text-sm font-medium">
                      {t('setups.form.positionNoteLabel')}
                    </label>
                    <Input
                      id={`channel-note-${row.key}`}
                      value={row.position_note}
                      placeholder={t('setups.form.positionNotePlaceholder')}
                      onChange={(event) =>
                        updateRow(row.key, { position_note: event.target.value })
                      }
                    />
                  </div>

                  <div className="space-y-1.5">
                    <label htmlFor={`channel-distance-${row.key}`} className="text-sm font-medium">
                      {t('setups.form.distanceLabel')}
                    </label>
                    <Input
                      id={`channel-distance-${row.key}`}
                      type="number"
                      min={1}
                      step="any"
                      value={row.inter_electrode_distance_mm}
                      placeholder="20"
                      onChange={(event) =>
                        updateRow(row.key, { inter_electrode_distance_mm: event.target.value })
                      }
                    />
                  </div>

                  <div className="flex items-center gap-3 self-end pb-1.5">
                    <Checkbox
                      id={`channel-skin-${row.key}`}
                      checked={row.skin_prep_done}
                      onCheckedChange={(checked) =>
                        updateRow(row.key, { skin_prep_done: checked === true })
                      }
                    />
                    <label htmlFor={`channel-skin-${row.key}`} className="text-sm">
                      {t('setups.form.skinPrepLabel')}
                    </label>
                  </div>

                  <div className="space-y-1.5 sm:col-span-2">
                    <label htmlFor={`channel-photo-${row.key}`} className="text-sm font-medium">
                      {t('setups.form.photoLabel')}
                    </label>
                    <Input
                      id={`channel-photo-${row.key}`}
                      type="file"
                      accept={PHOTO_ACCEPT}
                      onChange={(event) => {
                        const file = event.target.files?.[0] ?? null
                        updateRow(row.key, { photo: file })
                        event.target.value = ''
                      }}
                    />
                    <p className="text-xs text-muted-foreground">{t('setups.form.photoLimits')}</p>
                    {row.photo !== null ? (
                      <p className="text-xs text-muted-foreground" aria-live="polite">
                        {t('setups.form.photoSelected', {
                          name: row.photo.name,
                          size: formatBytes(row.photo.size),
                        })}
                      </p>
                    ) : null}
                  </div>
                </>
              ) : null}
            </div>

            {row.muscle !== '' ? (
              <div className="mt-3">
                <PlacementGuideCard
                  muscleId={row.muscle}
                  muscleName={muscleNameById.get(row.muscle)}
                  compact
                />
              </div>
            ) : null}

            {rowError ? (
              <ul role="alert" className="mt-3 list-disc space-y-1 pl-5 text-sm text-destructive">
                {Object.values(rowError.fields).map((message) => (
                  <li key={message}>{message}</li>
                ))}
              </ul>
            ) : null}
          </section>
        )
      })}

      <Button
        type="button"
        variant="secondary"
        size="sm"
        onClick={() => onChange([...rows, emptyChannelRow()])}
      >
        <Plus className="size-4" aria-hidden />
        {t('setups.form.addChannel')}
      </Button>
    </div>
  )
}

/** Taille lisible d'un fichier (affichée après sélection de la photo). */
function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} o`
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} Ko`
  return `${(bytes / (1024 * 1024)).toFixed(1)} Mo`
}
