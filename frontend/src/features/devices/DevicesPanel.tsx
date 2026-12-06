import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Activity } from 'lucide-react'
import { toast } from 'sonner'
import { useSearchParams } from 'react-router'
import { useTranslation } from 'react-i18next'
import { useState } from 'react'

import { ApiError } from '@/api/client'
import { queryKeys } from '@/api/queryKeys'
import { PageHeader } from '@/components/PageHeader'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { Skeleton } from '@/components/ui/skeleton'
import { useMediaQuery } from '@/hooks/useMediaQuery'

import {
  listDevices,
  modelCapabilities,
  modelConnectionTypes,
  retireDevice,
  type Device,
  type DeviceStatus,
} from './deviceApi'

/** Valeur du filtre « tous les statuts » (le Select shadcn n'accepte pas de valeur vide). */
const ALL_STATUSES = 'all'

/** Badge de statut d'un capteur (actif / retiré). */
function StatusBadge({ status }: { status: DeviceStatus }) {
  const { t } = useTranslation()
  if (status === 'active') return <Badge variant="success">{t('devices.status.active')}</Badge>
  return <Badge variant="secondary">{t('devices.status.retired')}</Badge>
}

/** Pastille pour un capteur dont le modèle est marqué temporaire (test — P08). */
function TemporaryBadge() {
  const { t } = useTranslation()
  return <Badge variant="warning">{t('devices.temporaryBadge')}</Badge>
}

/** Affiche la série (ou « — » pour un modèle temporaire sans série — jamais inventée). */
function SerialCell({ serial }: { serial: string | null | undefined }) {
  return <>{serial ?? '—'}</>
}

/** Badge de connexion : en ligne / hors ligne (jamais calculé à partir de ``last_seen_at``). */
function ConnectionBadge({ device }: { device: Device }) {
  const { t } = useTranslation()
  if (device.connected) {
    return (
      <Badge variant="success" data-testid="device-online">
        <span aria-hidden className="mr-1 inline-block size-1.5 rounded-full bg-success" />
        {t('devices.online')}
      </Badge>
    )
  }
  return (
    <Badge variant="secondary" data-testid="device-offline">
      <span
        aria-hidden
        className="mr-1 inline-block size-1.5 rounded-full bg-muted-foreground/50"
      />
      {t('devices.offline')}
    </Badge>
  )
}

/** Niveau de batterie rapporté par le relay (null → « — », honnête). */
function BatteryLevel({ level }: { level: number | null | undefined }) {
  if (level === null || level === undefined) return <>—</>
  return <>{level} %</>
}

/** État d'acquisition rapporté par le relay, dans une forme stable d'affichage. */
function AcquisitionLabel({ device }: { device: Device }) {
  const { t } = useTranslation()
  const acq = device.acquisition
  if (!acq) return <>{t('devices.acquisitionIdle')}</>
  switch (acq.state) {
    case 'recording':
      return <>{t('devices.acquisitionRecording')}</>
    case 'paused':
      return <>{t('devices.acquisitionPaused')}</>
    case 'idle':
      return <>{t('devices.acquisitionIdle')}</>
    default:
      return <>{t('devices.acquisitionUnknown')}</>
  }
}

/**
 * Capteurs (F08) : liste des capteurs visibles (propres + partages `devices:read`),
 * filtre de statut synchronisé avec l'URL, pagination backend. Le panneau est en
 * lecture seule : les capteurs sont enregistrés par le relay (desktop), jamais
 * depuis l'application. Détail des capacités du modèle en dialogue, désactivation
 * logique confirmée (irréversible côté backend).
 */
export function DevicesPanel() {
  const { t, i18n } = useTranslation()
  const queryClient = useQueryClient()
  // Le tableau ne tient pas sur un écran de 390 px : liste empilée sous le
  // breakpoint `sm` (640 px), tableau au-dessus.
  const isDesktop = useMediaQuery('(min-width: 640px)')

  // Filtres synchronisés avec l'URL (`?status=…&page=…`).
  const [searchParams, setSearchParams] = useSearchParams()
  const statusParam = searchParams.get('status')
  const status: DeviceStatus | undefined =
    statusParam === 'active' || statusParam === 'retired' ? statusParam : undefined
  const page = Math.max(1, Number(searchParams.get('page') ?? '1') || 1)

  const setParam = (key: string, value: string | null) => {
    const next = new URLSearchParams(searchParams)
    if (value === null) next.delete(key)
    else next.set(key, value)
    // Un changement de filtre repart à la page 1.
    if (key !== 'page') next.delete('page')
    setSearchParams(next)
  }

  const [detail, setDetail] = useState<Device | null>(null)
  const [retireTarget, setRetireTarget] = useState<Device | null>(null)
  const [retiring, setRetiring] = useState(false)
  const [retireError, setRetireError] = useState<string | null>(null)

  const { data, isPending, isError, refetch } = useQuery({
    queryKey: queryKeys.devices.list(page, status ? { status } : undefined),
    queryFn: () => listDevices(page, status ? { status } : undefined),
  })

  const onConfirmRetire = async () => {
    if (!retireTarget || retiring) return // Protection contre le double envoi.
    setRetiring(true)
    setRetireError(null)
    try {
      await retireDevice(retireTarget.id)
      toast(t('devices.retiredToast'))
      setRetireTarget(null)
      setDetail(null)
      void queryClient.invalidateQueries({ queryKey: queryKeys.devices.all })
    } catch (error) {
      setRetireError(
        error instanceof ApiError && error.status === 0
          ? t('auth.errors.network')
          : t('auth.errors.server'),
      )
    } finally {
      setRetiring(false)
    }
  }

  const formatActivity = (value: string | null) => {
    if (!value) return t('devices.neverSeen')
    try {
      return new Intl.DateTimeFormat(i18n.resolvedLanguage ?? 'fr', {
        dateStyle: 'medium',
        timeStyle: 'short',
      }).format(new Date(value))
    } catch {
      return value
    }
  }

  const devices = data?.results ?? []
  const deviceName = (device: Device) => device.name || device.serial_number || '—'
  const isTemporary = (device: Device) => device.device_model?.temporary === true
  /** Capteur hors ligne : rendu visible mais actionnable — jamais sélectionnable. */
  const isDisabled = (device: Device) => device.connected !== true

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow={t('devices.eyebrow')}
        title={t('devices.title')}
        description={t('devices.description')}
      />

      <Card>
        <CardContent className="space-y-4 pt-6">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <p className="text-sm text-muted-foreground" aria-live="polite">
              {t('devices.count', { count: data?.count ?? 0 })}
            </p>
            <div className="flex items-center gap-2">
              <label htmlFor="device-status-filter" className="sr-only">
                {t('devices.filter.statusLabel')}
              </label>
              <Select
                value={status ?? ALL_STATUSES}
                onValueChange={(value) => setParam('status', value === ALL_STATUSES ? null : value)}
              >
                <SelectTrigger id="device-status-filter" className="w-44">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={ALL_STATUSES}>{t('devices.filter.allStatuses')}</SelectItem>
                  <SelectItem value="active">{t('devices.status.active')}</SelectItem>
                  <SelectItem value="retired">{t('devices.status.retired')}</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>

          {isError ? (
            <div role="alert" className="flex flex-col items-center gap-3 py-10 text-center">
              <p className="text-sm font-medium">{t('errorState.defaultTitle')}</p>
              <p className="max-w-sm text-sm text-muted-foreground">
                {t('errorState.defaultMessage')}
              </p>
              <Button variant="secondary" size="sm" onClick={() => void refetch()}>
                {t('common.retry')}
              </Button>
            </div>
          ) : isPending ? (
            <div className="space-y-3" aria-busy data-testid="devices-loading">
              {[0, 1, 2].map((row) => (
                <div key={row} className="flex items-center gap-4">
                  <Skeleton className="h-5 w-1/3" />
                  <Skeleton className="h-5 w-1/5" />
                  <Skeleton className="hidden h-5 w-1/6 sm:block" />
                  <Skeleton className="ml-auto h-5 w-1/4" />
                </div>
              ))}
            </div>
          ) : devices.length === 0 ? (
            <div className="flex flex-col items-center gap-2 py-10 text-center">
              <Activity className="size-8 text-muted-foreground/60" aria-hidden />
              <p className="text-sm font-medium">{t('devices.emptyTitle')}</p>
              <p className="max-w-sm text-sm text-muted-foreground">{t('devices.emptyMessage')}</p>
            </div>
          ) : (
            <>
              {isDesktop ? (
                <div className="overflow-x-auto">
                  <table className="w-full border-collapse text-sm">
                    <thead>
                      <tr className="border-b border-border text-left text-muted-foreground">
                        <th scope="col" className="py-2 pr-4 font-medium">
                          {t('devices.column.name')}
                        </th>
                        <th scope="col" className="py-2 pr-4 font-medium">
                          {t('devices.column.model')}
                        </th>
                        <th scope="col" className="py-2 pr-4 font-medium">
                          {t('devices.column.serial')}
                        </th>
                        <th scope="col" className="py-2 pr-4 font-medium">
                          {t('devices.column.firmware')}
                        </th>
                        <th scope="col" className="py-2 pr-4 font-medium">
                          {t('devices.column.lastActivity')}
                        </th>
                        <th scope="col" className="py-2 text-right font-medium">
                          <span className="sr-only">{t('devices.column.actions')}</span>
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {devices.map((device) => (
                        <tr key={device.id} className="border-b border-border/60 last:border-0">
                          <td className="py-3 pr-4">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="font-medium">{deviceName(device)}</span>
                              <StatusBadge status={device.status} />
                              <ConnectionBadge device={device} />
                              {isTemporary(device) ? <TemporaryBadge /> : null}
                            </div>
                            <dl className="mt-1 grid grid-cols-[auto_1fr] gap-x-3 gap-y-0.5 text-xs text-muted-foreground">
                              <dt className="text-muted-foreground/80">{t('devices.battery')}</dt>
                              <dd>
                                <BatteryLevel level={device.battery_level} />
                              </dd>
                              <dt className="text-muted-foreground/80">
                                {t('devices.acquisition')}
                              </dt>
                              <dd>
                                <AcquisitionLabel device={device} />
                              </dd>
                            </dl>
                          </td>
                          <td className="py-3 pr-4 text-muted-foreground">
                            {device.device_model.manufacturer} — {device.device_model.name}
                          </td>
                          <td className="py-3 pr-4 font-mono text-xs text-muted-foreground">
                            <SerialCell serial={device.serial_number} />
                          </td>
                          <td className="py-3 pr-4 text-muted-foreground">
                            {device.firmware_version || '—'}
                          </td>
                          <td className="py-3 pr-4 text-muted-foreground">
                            {formatActivity(device.last_seen_at)}
                          </td>
                          <td className="py-3 text-right">
                            <div className="flex justify-end gap-1">
                              <Button
                                variant="ghost"
                                size="sm"
                                disabled={isDisabled(device)}
                                onClick={() => setDetail(device)}
                              >
                                {t('devices.detail')}
                              </Button>
                              {device.status === 'active' ? (
                                <Button
                                  variant="ghost"
                                  size="sm"
                                  disabled={isDisabled(device)}
                                  className="text-destructive hover:bg-destructive/10 hover:text-destructive"
                                  onClick={() => {
                                    setRetireTarget(device)
                                    setRetireError(null)
                                  }}
                                >
                                  {t('devices.retire')}
                                </Button>
                              ) : null}
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <ul className="divide-y divide-border/60 overflow-hidden rounded-xl border border-border/60">
                  {devices.map((device) => (
                    <li key={device.id} className="space-y-3 p-4">
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0 space-y-2">
                          <p className="truncate text-sm font-medium">{deviceName(device)}</p>
                          <div className="flex flex-wrap items-center gap-2">
                            <StatusBadge status={device.status} />
                            <ConnectionBadge device={device} />
                            {isTemporary(device) ? <TemporaryBadge /> : null}
                          </div>
                        </div>
                        {device.status === 'active' ? (
                          <Button
                            variant="ghost"
                            size="sm"
                            disabled={isDisabled(device)}
                            className="shrink-0 text-destructive hover:bg-destructive/10 hover:text-destructive"
                            onClick={() => {
                              setRetireTarget(device)
                              setRetireError(null)
                            }}
                          >
                            {t('devices.retire')}
                          </Button>
                        ) : null}
                      </div>
                      <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-sm">
                        <dt className="text-muted-foreground">{t('devices.column.model')}</dt>
                        <dd>
                          {device.device_model.manufacturer} — {device.device_model.name}
                        </dd>
                        <dt className="text-muted-foreground">{t('devices.column.serial')}</dt>
                        <dd className="font-mono text-xs">
                          <SerialCell serial={device.serial_number} />
                        </dd>
                        {device.firmware_version ? (
                          <>
                            <dt className="text-muted-foreground">
                              {t('devices.column.firmware')}
                            </dt>
                            <dd>{device.firmware_version}</dd>
                          </>
                        ) : null}
                        <dt className="text-muted-foreground">{t('devices.battery')}</dt>
                        <dd>
                          <BatteryLevel level={device.battery_level} />
                        </dd>
                        <dt className="text-muted-foreground">{t('devices.acquisition')}</dt>
                        <dd>
                          <AcquisitionLabel device={device} />
                        </dd>
                        <dt className="text-muted-foreground">
                          {t('devices.column.lastActivity')}
                        </dt>
                        <dd>{formatActivity(device.last_seen_at)}</dd>
                      </dl>
                      <Button
                        variant="secondary"
                        size="sm"
                        disabled={isDisabled(device)}
                        onClick={() => setDetail(device)}
                      >
                        {t('devices.detail')}
                      </Button>
                    </li>
                  ))}
                </ul>
              )}

              <div className="flex items-center justify-between">
                <Button
                  variant="ghost"
                  size="sm"
                  disabled={!data?.previous}
                  onClick={() => setParam('page', String(page - 1))}
                >
                  {t('dataTable.previous')}
                </Button>
                <span className="text-sm text-muted-foreground" aria-live="polite">
                  {t('devices.pageInfo', { page })}
                </span>
                <Button
                  variant="ghost"
                  size="sm"
                  disabled={!data?.next}
                  onClick={() => setParam('page', String(page + 1))}
                >
                  {t('dataTable.next')}
                </Button>
              </div>
            </>
          )}
        </CardContent>
      </Card>

      {/* Détail d'un capteur : caractéristiques + capacités du modèle. */}
      <DeviceDetailDialog
        device={detail}
        onClose={() => setDetail(null)}
        lastSeenLabel={detail ? formatActivity(detail.last_seen_at) : ''}
        onRetire={(device) => {
          setRetireTarget(device)
          setRetireError(null)
        }}
      />

      {/* Confirmation de désactivation (irréversible). */}
      <Dialog open={retireTarget !== null} onOpenChange={(open) => !open && setRetireTarget(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t('devices.retireTitle')}</DialogTitle>
            <DialogDescription>
              {retireTarget
                ? t('devices.retireDescription', {
                    name: retireTarget.name || retireTarget.serial_number || '—',
                  })
                : ''}
            </DialogDescription>
          </DialogHeader>
          {retireError ? (
            <p role="alert" className="text-sm text-destructive">
              {retireError}
            </p>
          ) : null}
          <DialogFooter>
            <Button variant="ghost" onClick={() => setRetireTarget(null)} disabled={retiring}>
              {t('devices.cancel')}
            </Button>
            <Button
              variant="destructive"
              onClick={() => void onConfirmRetire()}
              disabled={retiring}
            >
              {retiring ? t('devices.retiring') : t('devices.confirmRetire')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}

/** Détail d'un capteur : identité, firmware, dernière activité et capacités du modèle. */
function DeviceDetailDialog({
  device,
  onClose,
  lastSeenLabel,
  onRetire,
}: {
  device: Device | null
  onClose: () => void
  lastSeenLabel: string
  onRetire: (device: Device) => void
}) {
  const { t } = useTranslation()
  if (!device) return null
  const capabilities = modelCapabilities(device.device_model)
  const connectionTypes = modelConnectionTypes(device.device_model)
  const temporary = device.device_model?.temporary === true

  return (
    <Dialog open={device !== null} onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle className="flex flex-wrap items-center gap-2">
            {device.name || device.serial_number || '—'}
            {temporary ? <TemporaryBadge /> : null}
          </DialogTitle>
          <DialogDescription>
            {device.device_model.manufacturer} — {device.device_model.name}
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-sm">
            <dt className="text-muted-foreground">{t('devices.column.serial')}</dt>
            <dd className="font-mono text-xs">
              <SerialCell serial={device.serial_number} />
            </dd>
            <dt className="text-muted-foreground">{t('devices.column.firmware')}</dt>
            <dd>{device.firmware_version || '—'}</dd>
            <dt className="text-muted-foreground">{t('devices.column.status')}</dt>
            <dd className="flex flex-wrap items-center gap-2">
              <StatusBadge status={device.status} />
              <ConnectionBadge device={device} />
            </dd>
            <dt className="text-muted-foreground">{t('devices.battery')}</dt>
            <dd>
              <BatteryLevel level={device.battery_level} />
            </dd>
            <dt className="text-muted-foreground">{t('devices.acquisition')}</dt>
            <dd>
              <AcquisitionLabel device={device} />
            </dd>
            <dt className="text-muted-foreground">{t('devices.column.lastActivity')}</dt>
            <dd>{lastSeenLabel}</dd>
          </dl>

          {temporary ? (
            <p className="rounded-md border border-warning/40 bg-warning/10 px-3 py-2 text-sm text-warning">
              {t('devices.temporaryHint')}
            </p>
          ) : null}

          <div className="space-y-2">
            <h3 className="text-sm font-medium">{t('devices.detailDialog.capabilities')}</h3>
            <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-sm">
              <dt className="text-muted-foreground">{t('devices.detailDialog.channelsMax')}</dt>
              <dd>{capabilities.emg_channels_max ?? '—'}</dd>
              <dt className="text-muted-foreground">{t('devices.detailDialog.imu')}</dt>
              <dd>
                {capabilities.imu === true
                  ? t('devices.detailDialog.yes')
                  : capabilities.imu === false
                    ? t('devices.detailDialog.no')
                    : '—'}
              </dd>
              <dt className="text-muted-foreground">{t('devices.detailDialog.sampleRates')}</dt>
              <dd>
                {capabilities.sample_rates?.length ? capabilities.sample_rates.join(', ') : '—'}
              </dd>
              <dt className="text-muted-foreground">{t('devices.detailDialog.resolutionBits')}</dt>
              <dd>{capabilities.resolution_bits ?? '—'}</dd>
              <dt className="text-muted-foreground">{t('devices.detailDialog.connectionTypes')}</dt>
              <dd>{connectionTypes.length ? connectionTypes.join(', ') : '—'}</dd>
            </dl>
          </div>
        </div>

        <DialogFooter>
          {device.status === 'active' ? (
            <Button variant="destructive" onClick={() => onRetire(device)}>
              {t('devices.retire')}
            </Button>
          ) : null}
          <Button variant="ghost" onClick={onClose}>
            {t('common.close')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
