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
 *
 * Mode `bare` : sans conteneur carte — rendu directement sur la surface
 * sombre immersive du hero (tons « inverse », contrôles compositibles,
 * graphique plus haut). Chaque changement de zone / d'indicateur / de période
 * déclenche une requête distincte (le cache des autres combinaisons est conservé).
 */

import { useMemo, useState, type ReactNode } from 'react'
import { X } from 'lucide-react'
import {
  Area,
  AreaChart,
  CartesianGrid,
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
import { cn } from '@/lib/utils'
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
import { useMediaQuery } from '@/hooks/useMediaQuery'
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
  /** Rendu sans conteneur carte, pour la surface sombre immersive du hero. */
  bare?: boolean
}

/** Sélecteur compact (libellé au-dessus, largeur bornée). */
function TrendSelect({
  id,
  label,
  value,
  onValueChange,
  bare = false,
  children,
}: {
  /** Identifiant HTML stable (liant libellé et contrôle pour l’accessibilité). */
  id: string
  label: string
  value: string
  onValueChange: (value: string) => void
  /** Ton sombre immersif : libellé clair, fond tuile, bordure inversée. */
  bare?: boolean
  children: ReactNode
}) {
  return (
    <div className="flex flex-col gap-1">
      <span
        id={`trend-select-${id}`}
        className={cn('text-xs', bare ? 'text-inverse-muted' : 'text-muted-foreground')}
      >
        {label}
      </span>
      <Select value={value} onValueChange={onValueChange}>
        <SelectTrigger
          aria-labelledby={`trend-select-${id}`}
          className={cn(
            'h-9 w-full min-w-36 sm:w-44',
            bare && 'border-inverse-border bg-inverse-tile text-inverse-foreground',
          )}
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
  bare = false,
}: TrendCardProps) {
  const { t, i18n } = useTranslation()
  const chartTheme = useChartTheme()
  const reducedMotion = useMediaQuery('(prefers-reduced-motion: reduce)')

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

  const content = (
    <>
      <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-4">
        <div className="min-w-0">
          <p
            className={cn(
              'mb-1.5 flex items-center gap-2 text-[11px] font-semibold uppercase tracking-[0.16em]',
              bare ? 'text-inverse-accent' : 'text-volt-strong',
            )}
          >
            <span
              aria-hidden="true"
              className={cn('size-1.5 rounded-full', bare ? 'bg-inverse-accent' : 'bg-volt')}
            />
            {t('appDashboard.hero.eyebrow')}
          </p>
          <h2
            className={cn(
              'text-title font-bold tracking-tight',
              bare ? 'text-inverse-foreground' : 'text-foreground',
            )}
          >
            {t('appDashboard.trend.title')}
          </h2>
          <p
            className={cn(
              'mt-1 max-w-prose truncate text-sm sm:text-base',
              bare ? 'text-inverse-muted' : 'text-muted-foreground',
            )}
          >
            {metricLabel}
            {unit ? ` (${unit})` : ''} — {t('appDashboard.trend.description')}
          </p>
          {zone ? (
            <Badge
              variant="outline"
              className={cn(
                'mt-3 gap-1.5',
                bare && 'border-inverse-border bg-inverse-tile text-inverse-foreground',
              )}
            >
              {t('appDashboard.trend.zonePrefix')} {zoneLabel ?? zone}
              {onZoneClear ? (
                <button
                  type="button"
                  onClick={onZoneClear}
                  aria-label={t('appDashboard.trend.clearZone')}
                  className={cn(
                    '-mr-1 rounded-full p-0.5',
                    bare ? 'hover:bg-inverse-foreground/10' : 'hover:bg-secondary-foreground/10',
                  )}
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
            bare={bare}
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
            bare={bare}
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
        <div
          className={cn('flex flex-col gap-3', bare ? 'h-64 sm:h-72' : 'h-64')}
          aria-hidden="true"
        >
          <Skeleton className="h-full w-full rounded-lg" />
        </div>
      ) : isError ? (
        <ErrorState
          tone={bare ? 'inverse' : 'default'}
          onRetry={() => void summaryQuery.refetch()}
        />
      ) : series.length === 0 ? (
        <EmptyState
          tone={bare ? 'inverse' : 'default'}
          title={t('appDashboard.trend.emptyTitle')}
          message={t('appDashboard.trend.emptyMessage')}
          actionLabel={onCreateSession ? t('appDashboard.trend.emptyAction') : undefined}
          onAction={onCreateSession}
        />
      ) : (
        <div className={cn('w-full', bare ? 'h-64 sm:h-72' : 'h-64')}>
          <ResponsiveContainer width="100%" height="100%">
            <AreaChart data={series} margin={{ top: 8, right: 8, left: -8, bottom: 0 }}>
              <defs>
                <linearGradient id="trendArea" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor={chartTheme.categorical[0]} stopOpacity={0.45} />
                  <stop offset="100%" stopColor={chartTheme.categorical[0]} stopOpacity={0.04} />
                </linearGradient>
              </defs>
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
              <Area
                type="monotone"
                dataKey="value"
                name={metricLabel}
                stroke={chartTheme.categorical[0]}
                strokeWidth={2}
                fill="url(#trendArea)"
                dot={{ r: 3, fill: chartTheme.categorical[0], strokeWidth: 0 }}
                activeDot={{ r: 4 }}
                animationDuration={reducedMotion ? 0 : 900}
              />
            </AreaChart>
          </ResponsiveContainer>
        </div>
      )}

      {!isPending && !isError && series.length > 0 ? (
        <CaveatList items={caveatItems} tone={bare ? 'inverse' : 'default'} />
      ) : null}
    </>
  )

  if (bare) {
    return <div className="flex flex-col gap-4 sm:gap-5">{content}</div>
  }

  return (
    <Card>
      <CardContent className="flex flex-col gap-4 p-4 sm:p-6">{content}</CardContent>
    </Card>
  )
}
