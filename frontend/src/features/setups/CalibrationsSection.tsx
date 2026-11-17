import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { FlaskConical, ShieldOff } from 'lucide-react'
import { toast } from 'sonner'
import { useTranslation } from 'react-i18next'
import { useState } from 'react'

import { ApiError } from '@/api/client'
import type { CalibrationListFilters } from '@/api/queryKeys'
import { queryKeys } from '@/api/queryKeys'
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
import { Textarea } from '@/components/ui/textarea'

import { authErrorMessage } from '@/features/authentication/authErrors'

import {
  invalidateCalibration,
  listCalibrations,
  type Calibration,
  type CalibrationType,
} from './calibrationApi'
import type { SensorSetup } from './setupApi'

const ALL = 'all'

export interface CalibrationsSectionProps {
  /** Sportif cible (athlète actif ou propre profil) ; `null` = en cours de résolution. */
  athleteId: string | null
  /** Confort d'interface : l'invalidation exige `setups:write` côté backend (403 sinon). */
  hasWrite: boolean
  /** Versions courantes du sportif (filtre « setup »). */
  setups: SensorSetup[]
}

/** Libellé du type de calibration (valeurs du backend). */
function typeLabel(t: ReturnType<typeof useTranslation>['t'], type: CalibrationType): string {
  return t(`setups.calibrationTypes.${type}`)
}

/**
 * Calibrations d'un sportif (F09) : liste par setup et canal, validité et état
 * (`applicable` fourni par le backend), invalidation manuelle avec motif. Les
 * calibrations sont créées par le module PC — l'interface ne fait que les
 * lister et les invalider.
 */
export function CalibrationsSection({ athleteId, hasWrite, setups }: CalibrationsSectionProps) {
  const { t, i18n } = useTranslation()
  const queryClient = useQueryClient()

  const [page, setPage] = useState(1)
  const [setupFilter, setSetupFilter] = useState<string>(ALL)
  const [typeFilter, setTypeFilter] = useState<string>(ALL)
  const [applicableFilter, setApplicableFilter] = useState<string>(ALL)
  const [invalidationTarget, setInvalidationTarget] = useState<Calibration | null>(null)

  const filters: CalibrationListFilters = {
    ...(setupFilter !== ALL ? { setup: setupFilter } : {}),
    ...(typeFilter !== ALL ? { type: typeFilter as CalibrationType } : {}),
    ...(applicableFilter !== ALL ? { applicable: applicableFilter === 'true' } : {}),
  }

  const { data, isPending, isError, refetch } = useQuery({
    queryKey: queryKeys.calibrations.list(athleteId ?? '', page, filters),
    queryFn: () =>
      listCalibrations(
        athleteId as string,
        page,
        Object.keys(filters).length > 0 ? filters : undefined,
      ),
    enabled: athleteId !== null,
  })

  const invalidation = useMutation({
    mutationFn: ({ id, reason }: { id: string; reason: string }) =>
      invalidateCalibration(id, reason),
    onSuccess: () => {
      toast(t('setups.calibrations.invalidatedToast'))
      setInvalidationTarget(null)
      void queryClient.invalidateQueries({ queryKey: queryKeys.calibrations.all })
    },
  })

  const formatDate = (value: string | null) => {
    if (value === null) return '—'
    try {
      return new Intl.DateTimeFormat(i18n.resolvedLanguage ?? 'fr', { dateStyle: 'medium' }).format(
        new Date(value),
      )
    } catch {
      return value
    }
  }

  const resetPage = () => setPage(1)
  const calibrations = data?.results ?? []

  return (
    <Card className="mt-4">
      <CardContent className="space-y-4 pt-6">
        <div role="note" className="rounded-lg bg-muted/40 p-3 text-sm text-muted-foreground">
          {t('setups.calibrations.explainer')}
        </div>

        <div className="grid gap-3 sm:grid-cols-3">
          <div className="space-y-1.5">
            <label htmlFor="cal-filter-setup" className="text-sm font-medium">
              {t('setups.calibrations.filterSetup')}
            </label>
            <Select
              value={setupFilter}
              onValueChange={(value) => {
                setSetupFilter(value)
                resetPage()
              }}
            >
              <SelectTrigger id="cal-filter-setup">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={ALL}>{t('setups.calibrations.filterAll')}</SelectItem>
                {setups.map((setup) => (
                  <SelectItem key={setup.id} value={setup.id}>
                    {setup.name} — {t('setups.version', { version: setup.version })}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div className="space-y-1.5">
            <label htmlFor="cal-filter-type" className="text-sm font-medium">
              {t('setups.calibrations.filterType')}
            </label>
            <Select
              value={typeFilter}
              onValueChange={(value) => {
                setTypeFilter(value)
                resetPage()
              }}
            >
              <SelectTrigger id="cal-filter-type">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={ALL}>{t('setups.calibrations.filterAll')}</SelectItem>
                <SelectItem value="mvc">{typeLabel(t, 'mvc')}</SelectItem>
                <SelectItem value="rest_baseline">{typeLabel(t, 'rest_baseline')}</SelectItem>
              </SelectContent>
            </Select>
          </div>

          <div className="space-y-1.5">
            <label htmlFor="cal-filter-applicable" className="text-sm font-medium">
              {t('setups.calibrations.filterApplicable')}
            </label>
            <Select
              value={applicableFilter}
              onValueChange={(value) => {
                setApplicableFilter(value)
                resetPage()
              }}
            >
              <SelectTrigger id="cal-filter-applicable">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={ALL}>{t('setups.calibrations.filterAll')}</SelectItem>
                <SelectItem value="true">{t('setups.calibrations.applicable')}</SelectItem>
                <SelectItem value="false">{t('setups.calibrations.notApplicable')}</SelectItem>
              </SelectContent>
            </Select>
          </div>
        </div>

        {isError ? (
          <div role="alert" className="flex flex-col items-center gap-3 py-8 text-center">
            <p className="text-sm font-medium">{t('errorState.defaultTitle')}</p>
            <p className="max-w-sm text-sm text-muted-foreground">
              {t('errorState.defaultMessage')}
            </p>
            <Button variant="secondary" size="sm" onClick={() => void refetch()}>
              {t('common.retry')}
            </Button>
          </div>
        ) : isPending || athleteId === null ? (
          <div className="space-y-2" aria-busy data-testid="calibrations-loading">
            {[0, 1].map((row) => (
              <Skeleton key={row} className="h-14 w-full rounded-xl" />
            ))}
          </div>
        ) : calibrations.length === 0 ? (
          <div className="flex flex-col items-center gap-2 py-8 text-center">
            <FlaskConical className="size-8 text-muted-foreground/60" aria-hidden />
            <p className="text-sm font-medium">{t('setups.calibrations.emptyTitle')}</p>
            <p className="max-w-sm text-sm text-muted-foreground">
              {t('setups.calibrations.emptyMessage')}
            </p>
          </div>
        ) : (
          <>
            <ul className="grid gap-3">
              {calibrations.map((calibration) => (
                <li
                  key={calibration.id}
                  className="rounded-xl border border-border/70 bg-muted/20 p-4"
                >
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 text-sm">
                    <span className="font-medium">{calibration.setup_channel.muscle.name}</span>
                    <Badge variant="outline" className="text-xs">
                      {t(`setups.sides.${calibration.setup_channel.side}`)}
                    </Badge>
                    <span className="text-muted-foreground">
                      {t('setups.channelNumber', { number: calibration.setup_channel.channel_id })}
                    </span>
                    <span className="text-muted-foreground">
                      {calibration.setup.name} —{' '}
                      {t('setups.version', { version: calibration.setup.version })}
                    </span>
                    <Badge
                      variant={calibration.type === 'mvc' ? 'default' : 'secondary'}
                      className="ml-auto"
                    >
                      {typeLabel(t, calibration.type)}
                    </Badge>
                  </div>

                  <dl className="mt-2 flex flex-wrap gap-x-6 gap-y-1 text-xs text-muted-foreground">
                    <div>
                      <dt className="inline font-medium">
                        {t('setups.calibrations.validFrom')} :{' '}
                      </dt>
                      <dd className="inline">{formatDate(calibration.valid_from)}</dd>
                    </div>
                    <div>
                      <dt className="inline font-medium">
                        {t('setups.calibrations.validUntil')} :{' '}
                      </dt>
                      <dd className="inline">{formatDate(calibration.valid_until)}</dd>
                    </div>
                  </dl>

                  {calibration.applicable ? (
                    <Badge variant="success" className="mt-2">
                      {t('setups.calibrations.applicable')}
                    </Badge>
                  ) : calibration.invalidated_at !== null ? (
                    <div className="mt-2 space-y-1">
                      <Badge variant="destructive">
                        <ShieldOff className="size-3" aria-hidden />
                        {t('setups.calibrations.invalidationLabel')}
                      </Badge>
                      {calibration.invalidation_reason !== '' ? (
                        <p className="text-xs text-muted-foreground">
                          {t('setups.calibrations.invalidationReason', {
                            reason: calibration.invalidation_reason,
                          })}
                        </p>
                      ) : null}
                    </div>
                  ) : (
                    <Badge variant="secondary" className="mt-2">
                      {t('setups.calibrations.expired')}
                    </Badge>
                  )}

                  {hasWrite && calibration.applicable ? (
                    <Button
                      variant="ghost"
                      size="sm"
                      className="mt-3 text-destructive hover:bg-destructive/10 hover:text-destructive"
                      onClick={() => setInvalidationTarget(calibration)}
                    >
                      <ShieldOff className="size-4" aria-hidden />
                      {t('setups.calibrations.invalidate')}
                    </Button>
                  ) : null}
                </li>
              ))}
            </ul>

            {data.next ? (
              <div className="flex justify-center">
                <Button variant="secondary" size="sm" onClick={() => setPage(page + 1)}>
                  {t('common.nextPage')}
                </Button>
              </div>
            ) : null}
          </>
        )}

        <CalibrationInvalidateDialog
          calibration={invalidationTarget}
          onOpenChange={(open) => {
            if (!open) setInvalidationTarget(null)
          }}
          onSubmit={(reason) => {
            if (invalidationTarget !== null) {
              invalidation.mutate({ id: invalidationTarget.id, reason })
            }
          }}
          isPending={invalidation.isPending}
          error={
            invalidation.error instanceof ApiError && invalidation.error.code === 'forbidden'
              ? t('setups.calibrations.forbidden')
              : invalidation.error !== null
                ? authErrorMessage(invalidation.error, {
                    network: t('auth.errors.network'),
                    fallback: t('auth.errors.server'),
                  })
                : null
          }
        />
      </CardContent>
    </Card>
  )
}

function CalibrationInvalidateDialog({
  calibration,
  onOpenChange,
  onSubmit,
  isPending,
  error,
}: {
  calibration: Calibration | null
  onOpenChange: (open: boolean) => void
  onSubmit: (reason: string) => void
  isPending: boolean
  error: string | null
}) {
  const { t } = useTranslation()
  const [reason, setReason] = useState('')

  const open = calibration !== null

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) setReason('')
        onOpenChange(next)
      }}
    >
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>{t('setups.calibrations.invalidateTitle')}</DialogTitle>
          <DialogDescription>{t('setups.calibrations.invalidateDescription')}</DialogDescription>
        </DialogHeader>

        {error ? (
          <p
            role="alert"
            className="rounded-lg border border-destructive/30 bg-destructive/10 px-3 py-2 text-sm text-destructive"
          >
            {error}
          </p>
        ) : null}

        <div className="space-y-1.5">
          <label htmlFor="cal-invalidate-reason" className="text-sm font-medium">
            {t('setups.calibrations.invalidateReasonLabel')}
          </label>
          <Textarea
            id="cal-invalidate-reason"
            rows={3}
            value={reason}
            placeholder={t('setups.calibrations.invalidateReasonPlaceholder')}
            onChange={(event) => setReason(event.target.value)}
          />
        </div>

        <DialogFooter>
          <Button
            type="button"
            variant="ghost"
            onClick={() => onOpenChange(false)}
            disabled={isPending}
          >
            {t('common.close')}
          </Button>
          <Button
            variant="destructive"
            disabled={isPending || reason.trim() === ''}
            onClick={() => onSubmit(reason.trim())}
          >
            {isPending
              ? t('setups.calibrations.invalidating')
              : t('setups.calibrations.invalidate')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
