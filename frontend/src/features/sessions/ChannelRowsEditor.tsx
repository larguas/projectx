import { Plus, Trash2 } from 'lucide-react'
import { useTranslation } from 'react-i18next'

import type { Device } from '@/features/devices/deviceApi'
import type { Muscle } from '@/features/exercises/muscleApi'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'

import type { DataType, Side } from './sessionApi'

/** Côtés et types de donnée (valeurs du backend) — ordre d'affichage stable. */
export const SIDE_OPTIONS: readonly Side[] = ['left', 'right', 'na']
export const DATA_TYPE_OPTIONS: readonly DataType[] = [
  'emg_raw',
  'emg_envelope',
  'imu_accel',
  'imu_gyro',
]

/** Ligne de canal en valeurs brutes (parsing à l'envoi, comme F09). */
export interface SessionChannelRow {
  key: string
  device: string
  channel_id: string
  muscle: string
  side: Side
  data_type: DataType
  units: string
}

let rowSeq = 0

/** Nouvelle ligne vide : côté `na`, type EMG brut (défauts du backend). */
export function emptyChannelRow(): SessionChannelRow {
  rowSeq += 1
  return {
    key: `session-channel-${Date.now()}-${rowSeq}`,
    device: '',
    channel_id: '1',
    muscle: '',
    side: 'na',
    data_type: 'emg_raw',
    units: '',
  }
}

interface ChannelRowsEditorProps {
  rows: SessionChannelRow[]
  onChange: (rows: SessionChannelRow[]) => void
  devices: Device[]
  muscles: Muscle[]
  /** Erreur du backend sur le champ `channels` (bandeau au-dessus des lignes). */
  error?: string
}

/**
 * Déclaration manuelle des canaux d'une séance SANS placement (F10) :
 * appareil, n° de canal, muscle, côté, type de donnée, unités. Avec un
 * placement, cette section est masquée (canaux copiés depuis le placement).
 */
export function ChannelRowsEditor({
  rows,
  onChange,
  devices,
  muscles,
  error,
}: ChannelRowsEditorProps) {
  const { t } = useTranslation()

  const update = (index: number, patch: Partial<SessionChannelRow>) => {
    onChange(rows.map((row, i) => (i === index ? { ...row, ...patch } : row)))
  }

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm font-medium">{t('sessions.create.channelsTitle')}</p>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          onClick={() => onChange([...rows, emptyChannelRow()])}
        >
          <Plus className="size-4" aria-hidden />
          {t('sessions.create.addChannel')}
        </Button>
      </div>
      <p className="text-xs text-muted-foreground">{t('sessions.create.channelsHint')}</p>

      {error ? (
        <p
          role="alert"
          className="rounded-lg border border-destructive/30 bg-destructive/10 px-3 py-2 text-sm text-destructive"
        >
          {Array.isArray(error) ? error.join(' ') : error}
        </p>
      ) : null}

      {devices.length === 0 ? (
        <p className="text-sm text-muted-foreground">{t('sessions.create.noDevices')}</p>
      ) : null}

      {rows.map((row, index) => (
        <div
          key={row.key}
          className="grid gap-2 rounded-lg border border-border/60 p-3 sm:grid-cols-[1fr_84px]"
        >
          <div className="space-y-1.5">
            <label className="text-xs font-medium text-muted-foreground">
              {t('sessions.create.channelDevice')}
            </label>
            <Select
              value={row.device || undefined}
              onValueChange={(value) => update(index, { device: value })}
            >
              <SelectTrigger aria-label={t('sessions.create.channelDevice')}>
                <SelectValue placeholder={t('sessions.create.chooseOption')} />
              </SelectTrigger>
              <SelectContent>
                {devices.map((device) => (
                  <SelectItem key={device.id} value={device.id}>
                    {device.name ?? device.serial_number}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1.5">
            <label
              htmlFor={`${row.key}-channel`}
              className="text-xs font-medium text-muted-foreground"
            >
              {t('sessions.create.channelId')}
            </label>
            <Input
              id={`${row.key}-channel`}
              type="number"
              min={1}
              step={1}
              value={row.channel_id}
              onChange={(event) => update(index, { channel_id: event.target.value })}
            />
          </div>
          <div className="space-y-1.5">
            <label className="text-xs font-medium text-muted-foreground">
              {t('sessions.summary.muscle')}
            </label>
            <Select
              value={row.muscle || undefined}
              onValueChange={(value) => update(index, { muscle: value })}
            >
              <SelectTrigger aria-label={t('sessions.summary.muscle')}>
                <SelectValue placeholder={t('sessions.create.chooseOption')} />
              </SelectTrigger>
              <SelectContent>
                {muscles.map((muscle) => (
                  <SelectItem key={muscle.id} value={muscle.id}>
                    {muscle.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1.5">
            <label className="text-xs font-medium text-muted-foreground">
              {t('sessions.summary.side')}
            </label>
            <Select
              value={row.side}
              onValueChange={(value) => update(index, { side: value as Side })}
            >
              <SelectTrigger aria-label={t('sessions.summary.side')}>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {SIDE_OPTIONS.map((side) => (
                  <SelectItem key={side} value={side}>
                    {t(`setups.sides.${side}`)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1.5">
            <label className="text-xs font-medium text-muted-foreground">
              {t('sessions.summary.dataType')}
            </label>
            <Select
              value={row.data_type}
              onValueChange={(value) => update(index, { data_type: value as DataType })}
            >
              <SelectTrigger aria-label={t('sessions.summary.dataType')}>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {DATA_TYPE_OPTIONS.map((dataType) => (
                  <SelectItem key={dataType} value={dataType}>
                    {t(`sessions.summary.dataTypes.${dataType}`)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1.5">
            <label
              htmlFor={`${row.key}-units`}
              className="text-xs font-medium text-muted-foreground"
            >
              {t('sessions.summary.units')}
            </label>
            <Input
              id={`${row.key}-units`}
              value={row.units}
              placeholder="µV"
              onChange={(event) => update(index, { units: event.target.value })}
            />
          </div>
          <div className="flex items-end justify-end sm:col-span-2">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              aria-label={t('sessions.create.removeChannel')}
              onClick={() => onChange(rows.filter((_, i) => i !== index))}
            >
              <Trash2 className="size-4" aria-hidden />
            </Button>
          </div>
        </div>
      ))}
    </div>
  )
}
