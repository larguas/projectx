import { useEffect, useMemo, useRef, useState } from 'react'
import { useQueries, type UseQueryResult } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'

import { queryKeys } from '@/api/queryKeys'
import { CaveatList } from '@/components/CaveatList'
import { ErrorState } from '@/components/ErrorState'
import { Badge } from '@/components/ui/badge'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Checkbox } from '@/components/ui/checkbox'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { Skeleton } from '@/components/ui/skeleton'
import { BACKEND_METRIC_ID_BY_ID } from '@/features/analytics/mapping'
import { CHANNEL_METRICS } from '@/features/analytics/metrics'
import type { MetricId } from '@/features/analytics/types'
import { athleteDisplayName } from '@/features/athletes/athleteDisplay'
import {
  getBalance,
  getProgress,
  type AthleteBalance,
  type AthleteProgress,
} from '@/features/comparison/comparisonApi'
import { caveatItems } from '@/features/comparison/mapping'

import { useCoachAthletes, type CoachAthleteEntry } from './useCoachAthletes'

/** Nombre de sportifs présélectionnés au premier chargement (comparaison immédiate). */
const DEFAULT_SELECTED = 2

/**
 * Comparaison de plusieurs sportifs (F16) : un indicateur choisi commun à tous,
 * puis pour chaque sportif sélectionné la dernière valeur de progression et le
 * statut d'équilibre G/D — chacun dans SA propre série, avec les réserves du
 * backend. Règle F14 reprise ici : aucune différence chiffrée ENTRE sportifs
 * (pas de classement) : sans setups et calibrations identiques, ce serait
 * trompeur. Les clés de requête sont celles de F14 (`comparison.progress` /
 * `comparison.balance`) : le cache est partagé avec la page Comparaison.
 */
export function CoachComparisonPanel() {
  const { t, i18n } = useTranslation()
  const [selectedIds, setSelectedIds] = useState<readonly string[]>([])
  const [metricId, setMetricId] = useState<MetricId>('rms')

  const { entries, isPending, error, refetch } = useCoachAthletes()

  // Présélection des deux premiers sportifs au premier chargement (une seule
  // fois : si l'utilisateur décoche tout, on ne réinitialise pas).
  const initializedRef = useRef(false)
  useEffect(() => {
    if (initializedRef.current || entries.length === 0) return
    initializedRef.current = true
    setSelectedIds(entries.slice(0, DEFAULT_SELECTED).map((entry) => entry.row.athlete.id))
  }, [entries])

  // Ordre de consultation stable : l'ordre du tableau de bord, pas l'ordre des clics.
  const selectedEntries = useMemo(() => {
    const selected = new Set(selectedIds)
    return entries.filter((entry) => selected.has(entry.row.athlete.id))
  }, [entries, selectedIds])

  const metricQuery = useMemo(() => ({ metric: BACKEND_METRIC_ID_BY_ID[metricId] }), [metricId])

  // Une seule entrée de hook par série (progression + équilibre) pour tous les
  // sportifs sélectionnés ; l'indicateur est commun (« indicateurs choisis »).
  const progressResults = useQueries({
    queries: selectedEntries.map((entry) => ({
      queryKey: queryKeys.comparison.progress(entry.row.athlete.id, metricQuery),
      queryFn: () => getProgress(entry.row.athlete.id, metricQuery),
    })),
  })
  const balanceResults = useQueries({
    queries: selectedEntries.map((entry) => ({
      queryKey: queryKeys.comparison.balance(entry.row.athlete.id, metricQuery),
      queryFn: () => getBalance(entry.row.athlete.id, metricQuery),
    })),
  })

  const locale = i18n.resolvedLanguage ?? 'fr'
  const metricMeta = CHANNEL_METRICS.find((meta) => meta.id === metricId) ?? CHANNEL_METRICS[0]
  const unit = metricMeta.unit
  const formatValue = (value: number) =>
    value.toLocaleString(locale, {
      minimumFractionDigits: metricMeta.precision,
      maximumFractionDigits: metricMeta.precision,
    })
  const formatDate = (iso: string) =>
    new Intl.DateTimeFormat(locale, { dateStyle: 'medium' }).format(new Date(iso))

  if (isPending) {
    return (
      <div className="flex flex-col gap-4" aria-busy>
        <Skeleton className="h-32 w-full rounded-lg" />
        <Skeleton className="h-48 w-full rounded-lg" />
      </div>
    )
  }

  if (error) {
    return (
      <ErrorState
        title={t('coachSpace.guard.errorTitle')}
        message={t('coachSpace.guard.errorMessage')}
        onRetry={() => void refetch()}
      />
    )
  }

  const toggle = (id: string) =>
    setSelectedIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]))

  return (
    <div className="flex flex-col gap-6">
      {/* Sélection des sportifs + indicateur commun. */}
      <Card>
        <CardContent className="flex flex-col gap-5 p-4 sm:p-6">
          <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-3">
            <div className="min-w-0">
              <h2 className="text-subheading font-semibold tracking-tight">
                {t('coachSpace.compare.title')}
              </h2>
              <p className="mt-1 text-sm text-muted-foreground">
                {t('coachSpace.compare.description')}
              </p>
            </div>
            <div className="flex flex-col gap-1">
              <span id="compare-select-metric" className="text-xs text-muted-foreground">
                {t('coachSpace.compare.metricLabel')}
              </span>
              <Select value={metricId} onValueChange={(value) => setMetricId(value as MetricId)}>
                <SelectTrigger
                  aria-labelledby="compare-select-metric"
                  className="h-9 w-full min-w-36 sm:w-44"
                >
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {CHANNEL_METRICS.map((meta) => (
                    <SelectItem key={meta.id} value={meta.id}>
                      {t(`analytics.metrics.${meta.id}.label`)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>

          <div className="flex flex-col gap-2">
            <h3 className="text-sm font-medium text-muted-foreground">
              {t('coachSpace.compare.selectAthletes')}
            </h3>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              {entries.map((entry) => {
                const id = entry.row.athlete.id
                const name = athleteDisplayName(entry.row.athlete)
                return (
                  <label
                    key={id}
                    className="flex cursor-pointer items-center gap-3 rounded-lg border border-border px-3 py-2 transition-colors duration-(--duration-fast) hover:bg-muted"
                  >
                    <Checkbox
                      checked={selectedIds.includes(id)}
                      onCheckedChange={() => toggle(id)}
                    />
                    <span className="min-w-0">
                      <span className="block truncate text-sm font-medium">{name}</span>
                      {entry.row.athlete.sport ? (
                        <span className="block truncate text-xs text-muted-foreground">
                          {entry.row.athlete.sport}
                        </span>
                      ) : null}
                    </span>
                  </label>
                )
              })}
            </div>
          </div>
        </CardContent>
      </Card>

      {/* Règle d'affichage : pas de classement entre sportifs (F14, reprise). */}
      <div className="rounded-md border border-border bg-muted/50 p-4 text-sm">
        <p className="font-medium">{t('coachSpace.compare.noRankingTitle')}</p>
        <p className="mt-1 text-muted-foreground">{t('coachSpace.compare.noRankingMessage')}</p>
        <p className="mt-1 text-muted-foreground">{t('coachSpace.compare.crossCaveat')}</p>
      </div>

      {selectedEntries.length < 2 ? (
        <p className="rounded-lg border border-dashed border-border px-6 py-10 text-center text-sm text-muted-foreground">
          {t('coachSpace.compare.noAthleteSelected')}
        </p>
      ) : (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
          {selectedEntries.map((entry, index) => (
            <AthleteComparisonCard
              key={entry.row.athlete.id}
              entry={entry}
              progress={progressResults[index]}
              balance={balanceResults[index]}
              unit={unit}
              formatValue={formatValue}
              formatDate={formatDate}
            />
          ))}
        </div>
      )}
    </div>
  )
}

interface AthleteComparisonCardProps {
  entry: CoachAthleteEntry
  progress: UseQueryResult<AthleteProgress>
  balance: UseQueryResult<AthleteBalance>
  unit: string
  formatValue: (value: number) => string
  formatDate: (iso: string) => string
}

/** Fiche d'un sportif dans la comparaison : progression + équilibre, chacun avec ses réserves. */
function AthleteComparisonCard({
  entry,
  progress,
  balance,
  unit,
  formatValue,
  formatDate,
}: AthleteComparisonCardProps) {
  const { t } = useTranslation()

  const name = athleteDisplayName(entry.row.athlete)
  const sport = entry.row.athlete.sport ?? ''

  const progressData = progress.data
  const balanceData = balance.data

  // Dernier point (tri chronologique croissant côté backend) = dernière valeur.
  const latestPoint = progressData?.points.length
    ? progressData.points[progressData.points.length - 1]
    : null
  const baselineDate = progressData?.baseline?.date ?? null

  const progressCaveats = caveatItems(progressData?.caveats ?? [], t)
  const balanceCaveats = caveatItems(balanceData?.caveats ?? [], t)
  const comparable = balanceData?.comparable ?? false

  return (
    <Card>
      <CardHeader className="pb-3">
        <CardTitle>{name}</CardTitle>
        {sport ? <p className="text-sm text-muted-foreground">{sport}</p> : null}
      </CardHeader>
      <CardContent className="flex flex-col gap-5">
        {/* Progression : dernière valeur de la série, référence et réserves. Le
            h3 nomme la section (pas d'aria-label : il y a une carte par sportif,
            des landmarks identiques seraient un échec axe `landmark-is-unique`). */}
        <section className="flex flex-col gap-2">
          <h3 className="text-sm font-semibold">{t('comparison.progress.title')}</h3>
          {progress.isPending && !progressData ? (
            <Skeleton className="h-16 w-full rounded-md" />
          ) : progress.isError ? (
            <ErrorState onRetry={() => void progress.refetch()} />
          ) : (
            <>
              <div className="flex flex-wrap items-baseline gap-x-5 gap-y-1 text-sm">
                {latestPoint ? (
                  <span>
                    <span className="text-muted-foreground">
                      {t('coachSpace.compare.latestValue')} :{' '}
                    </span>
                    <strong>
                      {formatValue(latestPoint.value)}
                      {unit ? ` ${unit}` : ''}
                    </strong>
                  </span>
                ) : null}
                {baselineDate ? (
                  <span className="text-muted-foreground">
                    {t('coachSpace.compare.baselineDate', { date: formatDate(baselineDate) })}
                  </span>
                ) : null}
                <span className="text-muted-foreground">
                  {t('coachSpace.compare.sessionsCount', {
                    count: progressData?.points.length ?? 0,
                  })}
                </span>
              </div>
              <CaveatList items={progressCaveats} />
            </>
          )}
        </section>

        {/* Équilibre G/D : statut de comparabilité + réserves (règle F14). */}
        <section className="flex flex-col gap-2">
          <div className="flex items-center justify-between gap-3">
            <h3 className="text-sm font-semibold">{t('comparison.balance.title')}</h3>
            {balanceData ? (
              <Badge variant={comparable ? 'success' : 'warning'}>
                {t(
                  comparable
                    ? 'coachSpace.compare.balanceComparable'
                    : 'coachSpace.compare.balanceNotComparable',
                )}
              </Badge>
            ) : null}
          </div>
          {balance.isPending && !balanceData ? (
            <Skeleton className="h-16 w-full rounded-md" />
          ) : balance.isError ? (
            <ErrorState onRetry={() => void balance.refetch()} />
          ) : balanceData ? (
            <>
              {!comparable ? (
                <p className="text-sm text-muted-foreground">
                  {t('comparison.balance.notComparableMessage')}
                </p>
              ) : null}
              <CaveatList items={balanceCaveats} />
            </>
          ) : null}
        </section>
      </CardContent>
    </Card>
  )
}
