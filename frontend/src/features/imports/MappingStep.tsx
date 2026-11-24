import { useEffect } from 'react'
import { useQuery } from '@tanstack/react-query'
import { zodResolver } from '@hookform/resolvers/zod'
import type { TFunction } from 'i18next'
import { useForm } from 'react-hook-form'
import { useTranslation } from 'react-i18next'
import { z } from 'zod'

import { queryKeys } from '@/api/queryKeys'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { Skeleton } from '@/components/ui/skeleton'

import { athleteDisplayName } from '@/features/athletes/athleteDisplay'
import { useAuthorizedAthletes } from '@/features/athletes/useAuthorizedAthletes'
import { listDevices } from '@/features/devices/deviceApi'
import { listCurrentSetups } from '@/features/setups/setupApi'

import type { ImportDataType, ImportFormatData } from './importApi'
import type { ParsedHeader } from './csvPreview'

/** Plafond de sécurité : ne pas suivre `next` indéfiniment si le backend répond mal. */
const MAX_PAGES = 5

/** Agrège une liste paginée sur toutes ses pages (plafond `MAX_PAGES`). */
async function aggregatePages<T>(
  list: (page: number) => Promise<{ results: T[]; next?: string | null }>,
): Promise<T[]> {
  const items: T[] = []
  let page = 1
  for (;;) {
    const data = await list(page)
    items.push(...data.results)
    if (!data.next || page >= MAX_PAGES) break
    page += 1
  }
  return items
}

/** Une ligne de correspondance : colonne de données → numéro de canal. */
export interface ImportChannelRow {
  name: string
  channelId: number
}

/** Valeurs du formulaire de correspondance (étape 2). */
export interface ImportFormValues {
  athlete: string
  /** UUID d'appareil, ou `''` pour « aucun ». */
  device: string
  /** UUID de placement, ou `''` pour « placement non déclaré ». */
  setup: string
  sampleRate: number
  /** Type de flux (valeur de `format.data_types`) ; contrôlé par le schéma. */
  dataType: string
  units: string
  channels: ImportChannelRow[]
}

function buildSchema(t: TFunction, dataTypes: readonly string[]) {
  return z
    .object({
      athlete: z.string().min(1, t('imports.mapping.errors.athleteRequired')),
      device: z.string(),
      setup: z.string(),
      // Champ vide → `undefined` (aucune valeur par défaut) → message « requis ».
      sampleRate: z
        .number({ error: t('imports.mapping.errors.sampleRateRequired') })
        .positive(t('imports.mapping.errors.sampleRatePositive')),
      dataType: z
        .string()
        .min(1, t('imports.mapping.errors.dataTypeRequired'))
        .refine((value) => dataTypes.includes(value), {
          message: t('imports.mapping.errors.dataTypeRequired'),
        }),
      units: z.string().max(32, t('imports.mapping.errors.unitsMax')),
      channels: z.array(
        z.object({
          name: z.string(),
          channelId: z
            .number({ error: t('imports.mapping.errors.channelRequired') })
            .int(t('imports.mapping.errors.channelInt'))
            .min(1, t('imports.mapping.errors.channelMin')),
        }),
      ),
    })
    .superRefine((values, ctx) => {
      // Unicité des canaux : une même colonne ne peut pas porter deux numéros.
      const seen = new Map<number, number>()
      values.channels.forEach((row, index) => {
        if (typeof row.channelId !== 'number' || Number.isNaN(row.channelId)) return
        const firstIndex = seen.get(row.channelId)
        if (firstIndex !== undefined) {
          ctx.addIssue({
            code: 'custom',
            path: ['channels', index, 'channelId'],
            message: t('imports.mapping.errors.channelUnique'),
          })
        } else {
          seen.set(row.channelId, index)
        }
      })
    })
}

/** Erreur de champ rattachée (même convention que les formulaires existants). */
function FieldError({ message }: { message?: string }) {
  if (!message) return null
  return (
    <p role="alert" className="text-xs text-destructive">
      {message}
    </p>
  )
}

interface MappingStepProps {
  format: ImportFormatData
  header: ParsedHeader
  onBack: () => void
  onNext: (values: ImportFormValues) => void
}

/**
 * Étape 2 « Correspondance » (F17) : chaque colonne de données est associée à
 * un canal (≥ 1, unique), plus les paramètres globaux du job. Le formulaire est
 * monté avec le fichier courant comme clé parentale : changer de fichier remet
 * la correspondance à zéro.
 */
export function MappingStep({ format, header, onBack, onNext }: MappingStepProps) {
  const { t } = useTranslation()

  // Types proposés par le format (jamais l'enum complète en dur).
  const dataTypes = format.data_types.filter((value): value is ImportDataType =>
    ['emg_raw', 'emg_rectified', 'emg_envelope', 'imu_accel', 'imu_gyro'].includes(value),
  )
  const defaultDataType: ImportDataType = dataTypes.includes('emg_raw')
    ? 'emg_raw'
    : (dataTypes[0] ?? 'emg_raw')

  const form = useForm<ImportFormValues>({
    resolver: zodResolver(buildSchema(t, format.data_types)),
    defaultValues: {
      athlete: '',
      device: '',
      setup: '',
      dataType: defaultDataType,
      units: '',
      channels: header.dataColumns.map((name, index) => ({ name, channelId: index + 1 })),
    },
  })

  const athleteId = form.watch('athlete')
  const setupId = form.watch('setup')

  // Options (chargées à l'entrée de l'étape).
  const athletesQuery = useAuthorizedAthletes()
  const devicesQuery = useQuery({
    queryKey: queryKeys.devices.catalog(),
    queryFn: () => aggregatePages(listDevices),
  })
  const setupsQuery = useQuery({
    queryKey: queryKeys.setups.currentCatalog(athleteId),
    enabled: Boolean(athleteId),
    queryFn: () => aggregatePages((page) => listCurrentSetups(athleteId, page)),
  })

  // Change de sportif : les choix rattachés au précédent ne sont plus valables.
  useEffect(() => {
    form.setValue('device', '')
    form.setValue('setup', '')
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `form` est stable (useForm).
  }, [athleteId])

  const athletes = athletesQuery.data ?? []
  const devices = devicesQuery.data ?? []
  const setups = setupsQuery.data ?? []
  const optionsLoading = athletesQuery.isPending || devicesQuery.isPending

  return (
    <form onSubmit={form.handleSubmit(onNext)} noValidate className="space-y-6">
      {/* Colonne horodatage détectée (non mappable). */}
      <p className="text-sm text-muted-foreground">
        {t('imports.mapping.timestampColumn', { name: header.timestamp })}
      </p>

      {/* Correspondance des colonnes de données. */}
      <div className="space-y-3">
        <h3 className="text-sm font-medium">{t('imports.mapping.title')}</h3>
        <div className="space-y-2">
          {form.watch('channels').map((row, index) => (
            <div
              key={row.name}
              className="grid gap-x-4 gap-y-1 sm:grid-cols-[minmax(0,1fr)_8rem] sm:items-center"
            >
              <Label htmlFor={`import-channel-${index}`} className="font-mono text-sm">
                {row.name}
              </Label>
              <div className="space-y-1">
                <Input
                  id={`import-channel-${index}`}
                  type="number"
                  inputMode="numeric"
                  min={1}
                  step={1}
                  placeholder={t('imports.mapping.channelPlaceholder')}
                  aria-label={`${t('imports.mapping.channelLabel')} — ${row.name}`}
                  {...form.register(`channels.${index}.channelId`, { valueAsNumber: true })}
                />
                <FieldError message={form.formState.errors.channels?.[index]?.channelId?.message} />
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* Paramètres globaux du job. */}
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="space-y-1.5">
          <Label htmlFor="import-athlete">{t('imports.mapping.athleteLabel')}</Label>
          <Select
            value={athleteId || undefined}
            onValueChange={(value) => form.setValue('athlete', value)}
            disabled={optionsLoading}
          >
            <SelectTrigger id="import-athlete" aria-label={t('imports.mapping.athleteLabel')}>
              <SelectValue placeholder={t('imports.mapping.athletePlaceholder')} />
            </SelectTrigger>
            <SelectContent>
              {athletes.map((athlete) => (
                <SelectItem key={athlete.id} value={athlete.id}>
                  {athleteDisplayName(athlete)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <FieldError message={form.formState.errors.athlete?.message} />
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="import-data-type">{t('imports.mapping.dataTypeLabel')}</Label>
          <Select
            value={form.watch('dataType')}
            onValueChange={(value) => form.setValue('dataType', value)}
          >
            <SelectTrigger id="import-data-type" aria-label={t('imports.mapping.dataTypeLabel')}>
              <SelectValue placeholder={t('imports.mapping.dataTypeLabel')} />
            </SelectTrigger>
            <SelectContent>
              {dataTypes.map((dataType) => (
                <SelectItem key={dataType} value={dataType}>
                  {t(`sessions.summary.dataTypes.${dataType}`)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <FieldError message={form.formState.errors.dataType?.message} />
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="import-sample-rate">{t('imports.mapping.sampleRateLabel')}</Label>
          <Input
            id="import-sample-rate"
            type="number"
            inputMode="decimal"
            min={1}
            step="any"
            {...form.register('sampleRate', { valueAsNumber: true })}
          />
          <FieldError message={form.formState.errors.sampleRate?.message} />
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="import-units">{t('imports.mapping.unitsLabel')}</Label>
          <Input
            id="import-units"
            placeholder={t('imports.mapping.unitsPlaceholder')}
            {...form.register('units')}
          />
          <FieldError message={form.formState.errors.units?.message} />
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="import-device">{t('imports.mapping.deviceLabel')}</Label>
          <Select
            value={form.watch('device') || 'none'}
            onValueChange={(value) => form.setValue('device', value === 'none' ? '' : value)}
            disabled={optionsLoading}
          >
            <SelectTrigger id="import-device" aria-label={t('imports.mapping.deviceLabel')}>
              <SelectValue placeholder={t('imports.mapping.devicePlaceholder')} />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="none">{t('imports.mapping.devicePlaceholder')}</SelectItem>
              {devices.map((device) => (
                <SelectItem key={device.id} value={device.id}>
                  {device.name || device.serial_number}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="import-setup">{t('imports.mapping.placementLabel')}</Label>
          <Select
            value={setupId || 'none'}
            onValueChange={(value) => form.setValue('setup', value === 'none' ? '' : value)}
            disabled={!athleteId || setupsQuery.isPending}
          >
            <SelectTrigger id="import-setup" aria-label={t('imports.mapping.placementLabel')}>
              <SelectValue placeholder={t('imports.mapping.placementPlaceholder')} />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="none">{t('imports.mapping.placementPlaceholder')}</SelectItem>
              {setups.map((setup) => (
                <SelectItem key={setup.id} value={setup.id}>
                  {setup.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      </div>

      {/* Placement non déclaré : badge + explication (règle de contenu). */}
      {!setupId ? (
        <div className="flex flex-col gap-1 rounded-lg border border-border/60 bg-muted/40 px-3 py-2 sm:flex-row sm:items-center sm:gap-3">
          <Badge variant="warning">{t('imports.mapping.noPlacementBadge')}</Badge>
          <p className="text-sm text-muted-foreground">
            {t('imports.mapping.noPlacementExplanation')}
          </p>
        </div>
      ) : null}

      {/* Options encore en chargement. */}
      {optionsLoading ? (
        <div className="space-y-2" aria-hidden="true">
          <Skeleton className="h-9 w-full sm:w-56" />
          <Skeleton className="h-9 w-full sm:w-56" />
        </div>
      ) : null}

      <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-between">
        <Button type="button" variant="secondary" onClick={onBack}>
          {t('imports.back')}
        </Button>
        <Button type="submit">{t('imports.next')}</Button>
      </div>
    </form>
  )
}
