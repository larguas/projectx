/**
 * F13 — Tendance d'un indicateur sur la période choisie.
 *
 * La série et les réserves viennent de l'endpoint de synthèse
 * (`GET /athletes/{id}/summary/?period=&metric=`) : un point par séance
 * terminée ET analysée (moyenne des canaux, calculée côté serveur), les
 * séances sans run réussi n'apparaissent pas. Les réserves affichées sont
 * celles du backend (`trend.caveats`), jamais recalculées ici. Période et
 * indicateur sont de l'état local : chaque changement déclenche une requête
 * distincte (le cache des autres combinaisons est conservé).
 */

import { useMemo, useState, type ReactNode } from 'react'
import { X } from 'lucide-react'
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
import { Badge } from '@/components/ui/badge'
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

import { useAthleteSummary } from './hooks'
import type { DashboardPeriod } from './types'

interface TrendCardProps {
  /** ID du profil consulté (`null` = compte neuf, requête désactivée). */
  athleteId: string | null
  /** Zone ciblée (code de groupe musculaire) : la tendance ne compte alors que
   * ses canaux (paramètre `zone` de la synthèse). */
  zone?: string | null
  /** Libellé backend de la zone (affiché dans le badge, si fourni). */
  zoneLabel?: string
  /** Retire la zone ciblée (revenir à la tendance globale). */
  onZoneClear?: () => void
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

/** Carte « Tendance » : indicateur + période choisis, zone ciblée éventuelle,
 * réserves du backend. */
export function TrendCard({
  athleteId,
  zone = null,
  zoneLabel,
  onZoneClear,
  onCreateSession,
}: TrendCardProps) {
  const { t, i18n } = useTranslation()
  const chartTheme = useChartTheme()

  const [metricId, setMetricId] = useState<MetricId>('rms')
  const [period, setPeriod] = useState<DashboardPeriod>('month')
  const summaryQuery = useAthleteSummary(athleteId, period, metricId, zone)

  // Compte neuf : la requête est désactivée et resterait « pending »
  // indéfiniment — on ne montre pas de squelette infini.
  const isPending = athleteId !== null && summaryQuery.isPending
  const isError = summaryQuery.isError
  const series = useMemo(
    () =>
      (summaryQuery.data?.trend.points ?? []).map((point) => ({
        date: point.date,
        value: point.value,
      })),
    [summaryQuery.data],
  )
  const caveatItems = useMemo(() => {
    const codes = summaryQuery.data?.trend.caveats ?? []
    return codes.map((code) =>
      t(`analytics.caveats.${code}`, {
        defaultValue: t('analytics.caveats.unknown', { code }),
      }),
    )
  }, [summaryQuery.data, t])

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
            {zone ? (
              <Badge variant="secondary" className="mt-2 gap-1">
                {t('appDashboard.trend.zonePrefix')} {zoneLabel ?? zone}
                {onZoneClear ? (
                  <button
                    type="button"
                    onClick={onZoneClear}
                    aria-label={t('appDashboard.trend.clearZone')}
                    className="-mr-1 rounded-full p-0.5 hover:bg-secondary-foreground/10"
                  >
                    <X aria-hidden="true" className="size-3" />
                  </button>
                ) : null}
              </Badge>
            ) : null}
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
          <ErrorState onRetry={() => void summaryQuery.refetch()} />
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
                <CartesianGrid
                  strokeDasharray="3 3"
                  stroke={chartTheme.grid}
                  vertical={false}
                  syncWithTicks
                />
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
                  // Le domaine « auto » pose sa borne inférieure sur le bord du
                  // tracé : ce padding (en pixels) décale la graduée la plus
                  // basse au-dessus des dates de l’axe X.
                  padding={{ bottom: 12 }}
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
