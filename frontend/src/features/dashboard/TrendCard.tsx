/**
 * F13 — Tendance d'un indicateur sur la période choisie.
 *
 * Un point par séance terminée ET analysée (moyenne des canaux, fournie par
 * le backend) : les séances sans run réussi n'apparaissent pas. Les réserves
 * de comparabilité affichées sont celles du backend (`caveats` des runs de la
 * fenêtre), jamais recalculées ici.
 */

import { useMemo, useState, type ReactNode } from 'react'
import {
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip as RechartsTooltip,
  XAxis,
  YAxis,
} from 'recharts'
import { useTranslation } from 'react-i18next'

import { CaveatList } from '@/components/CaveatList'
import { EmptyState } from '@/components/EmptyState'
import { ErrorState } from '@/components/ErrorState'
import { Card, CardContent } from '@/components/ui/card'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { Skeleton } from '@/components/ui/skeleton'
import { CHANNEL_METRICS } from '@/features/analytics/metrics'
import type { MetricId } from '@/features/analytics/types'
import { useChartTheme } from '@/lib/chart-theme'

import { buildTrendSeries, trendCaveatCodes } from './aggregate'
import type { DashboardPeriod, RunsBySessionId } from './types'
import type { SessionListRow } from '@/features/sessions/sessionApi'

interface TrendCardProps {
  isPending: boolean
  isError: boolean
  onRetry: () => void
  sessions: readonly SessionListRow[] | undefined
  runs: RunsBySessionId | undefined
  /** Action de l'état vide (« Créer une séance »). */
  onCreateSession?: () => void
}

/** Sélecteur compact (libellé au-dessus, largeur bornée). */
function TrendSelect({
  id,
  label,
  value,
  onValueChange,
  children,
}: {
  /** Identifiant HTML stable (liant libellé et contrôle pour l’accessibilité). */
  id: string
  label: string
  value: string
  onValueChange: (value: string) => void
  children: ReactNode
}) {
  return (
    <div className="flex flex-col gap-1">
      <span id={`trend-select-${id}`} className="text-xs text-muted-foreground">
        {label}
      </span>
      <Select value={value} onValueChange={onValueChange}>
        <SelectTrigger
          aria-labelledby={`trend-select-${id}`}
          className="h-9 w-full min-w-36 sm:w-44"
        >
          <SelectValue />
        </SelectTrigger>
        <SelectContent>{children}</SelectContent>
      </Select>
    </div>
  )
}

/** Carte « Tendance » : indicateur + période choisis, réserves du backend. */
export function TrendCard({
  isPending,
  isError,
  onRetry,
  sessions,
  runs,
  onCreateSession,
}: TrendCardProps) {
  const { t, i18n } = useTranslation()
  const chartTheme = useChartTheme()

  const [metricId, setMetricId] = useState<MetricId>('rms')
  const [period, setPeriod] = useState<DashboardPeriod>('month')

  const now = useMemo(() => new Date(), [])
  const series = useMemo(
    () => buildTrendSeries(sessions ?? [], runs ?? new Map(), metricId, period, now),
    [sessions, runs, metricId, period, now],
  )
  const caveatCodes = useMemo(
    () => trendCaveatCodes(sessions ?? [], runs ?? new Map(), period, now),
    [sessions, runs, period, now],
  )
  const caveatItems = useMemo(
    () =>
      caveatCodes.map((code) =>
        t(`analytics.caveats.${code}`, {
          defaultValue: t('analytics.caveats.unknown', { code }),
        }),
      ),
    [caveatCodes, t],
  )

  const metricMeta = CHANNEL_METRICS.find((meta) => meta.id === metricId) ?? CHANNEL_METRICS[0]
  const metricLabel = t(`analytics.metrics.${metricId}.label`)
  const unit = metricMeta?.unit ?? ''

  const dateTick = (iso: string) =>
    new Intl.DateTimeFormat(i18n.language, { day: '2-digit', month: 'short' }).format(new Date(iso))
  const tooltipDate = (iso: string) =>
    new Intl.DateTimeFormat(i18n.language, { dateStyle: 'medium' }).format(new Date(iso))

  return (
    <Card>
      <CardContent className="flex flex-col gap-4 p-4 sm:p-6">
        <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-3">
          <div className="min-w-0">
            <h2 className="text-subheading font-semibold tracking-tight">
              {t('appDashboard.trend.title')}
            </h2>
            <p className="truncate text-sm text-muted-foreground">
              {metricLabel}
              {unit ? ` (${unit})` : ''} — {t('appDashboard.trend.description')}
            </p>
          </div>
          <div className="flex flex-wrap gap-3">
            <TrendSelect
              id="metric"
              label={t('appDashboard.trend.metricLabel')}
              value={metricId}
              onValueChange={(value) => setMetricId(value as MetricId)}
            >
              {CHANNEL_METRICS.map((meta) => (
                <SelectItem key={meta.id} value={meta.id}>
                  {t(`analytics.metrics.${meta.id}.label`)}
                </SelectItem>
              ))}
            </TrendSelect>
            <TrendSelect
              id="period"
              label={t('appDashboard.trend.periodLabel')}
              value={period}
              onValueChange={(value) => setPeriod(value as DashboardPeriod)}
            >
              {(['week', 'month', 'quarter'] as const).map((id) => (
                <SelectItem key={id} value={id}>
                  {t(`appDashboard.trend.period.${id}`)}
                </SelectItem>
              ))}
            </TrendSelect>
          </div>
        </div>

        {isPending ? (
          <div className="flex h-64 flex-col gap-3" aria-hidden="true">
            <Skeleton className="h-full w-full" />
          </div>
        ) : isError ? (
          <ErrorState onRetry={onRetry} />
        ) : series.length === 0 ? (
          <EmptyState
            title={t('appDashboard.trend.emptyTitle')}
            message={t('appDashboard.trend.emptyMessage')}
            actionLabel={onCreateSession ? t('appDashboard.trend.emptyAction') : undefined}
            onAction={onCreateSession}
          />
        ) : (
          <div className="h-64 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={series} margin={{ top: 8, right: 8, left: -8, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke={chartTheme.grid} vertical={false} />
                <XAxis
                  dataKey="date"
                  tickLine={false}
                  axisLine={false}
                  tickFormatter={dateTick}
                  tick={{ fill: chartTheme.mutedForeground, fontSize: chartTheme.baseFontSize }}
                />
                <YAxis
                  tickLine={false}
                  axisLine={false}
                  width={48}
                  domain={['auto', 'auto']}
                  tick={{ fill: chartTheme.mutedForeground, fontSize: chartTheme.baseFontSize }}
                />
                <RechartsTooltip
                  cursor={{ stroke: chartTheme.border }}
                  formatter={(value) => [
                    `${Number(value).toLocaleString(i18n.language)}${unit ? ` ${unit}` : ''}`,
                    metricLabel,
                  ]}
                  labelFormatter={(label) => tooltipDate(String(label ?? ''))}
                />
                <Line
                  type="monotone"
                  dataKey="value"
                  name={metricLabel}
                  stroke={chartTheme.categorical[0]}
                  strokeWidth={2}
                  dot={{ r: 3, fill: chartTheme.categorical[0], strokeWidth: 0 }}
                  activeDot={{ r: 4 }}
                />
              </LineChart>
            </ResponsiveContainer>
          </div>
        )}

        {!isPending && !isError && series.length > 0 ? <CaveatList items={caveatItems} /> : null}
      </CardContent>
    </Card>
  )
}
