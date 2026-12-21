/**
 * F14 — Courbe de progression d'un indicateur dans le temps.
 *
 * La série vient de `GET /athletes/{id}/progress/` (feature 12) : un point par
 * séance terminée et analysée, avec son niveau de comparabilité PAR RAPPORT À LA
 * RÉFÉRENCE (baseline). Règles d'affichage F14 :
 * - les séances marquées `artifact` par le backend sont EXCLUES de la courbe
 *   (`progressChartPoints`) — leur caveat reste affiché ;
 * - les points sont regroupés par niveau de comparabilité : une série par
 *   niveau, couleur ET marque distinctes (le trait ne relie que les points du
 *   même niveau) ;
 * - infobulle : date, valeur, exercice, placement, calibration.
 * Rien n'est recalculé ici : valeurs, niveaux et caveats viennent du backend.
 */

import { useMemo } from 'react'
import type * as React from 'react'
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
import type { ComparabilityLevel } from '@/components/ComparabilityBadge'
import { Card, CardContent } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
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
import { useChartTheme, type ChartTheme } from '@/lib/chart-theme'
import { useMediaQuery } from '@/hooks/useMediaQuery'

import { useExerciseOptions, useProgress } from '../hooks'
import {
  caveatItems,
  PROGRESS_LEVELS,
  progressChartPoints,
  toProgressQuery,
  type ProgressFilters,
  type ProgressChartRow,
} from '../mapping'

/** Valeur du sélecteur « exercice » quand aucun filtre n'est actif (Select sans valeur vide). */
const ALL_EXERCISES = 'all'

interface ProgressChartProps {
  /** ID du profil consulté (`null` = compte neuf, requête désactivée). */
  athleteId: string | null
  /** Filtres d'affichage (indicateur, exercice, bornes de période). */
  filters: ProgressFilters
  /** Patch partiel appliqué par l'appelant à l'URL (filtres liés à l'URL, F14). */
  onFilterChange: (patch: Partial<ProgressFilters>) => void
}

/**
 * Marque d'un niveau de comparabilité (SVG, centrée sur `cx`/`cy`) : une forme
 * par niveau pour que la couleur ne soit jamais le seul porteur du sens.
 * Partagée entre les points du graphique et la légende.
 */
function levelShape(
  level: ComparabilityLevel,
  cx: number,
  cy: number,
  color: string,
): React.ReactElement {
  switch (level) {
    case 'identical':
      return <circle cx={cx} cy={cy} r={4} fill={color} />
    case 'equivalent':
      return <rect x={cx - 3.6} y={cy - 3.6} width={7.2} height={7.2} rx={1.5} fill={color} />
    case 'approximate': {
      const r = 4.8
      return (
        <path
          d={`M ${cx} ${cy - r} L ${cx + r * 0.95} ${cy + r * 0.72} L ${cx - r * 0.95} ${cy + r * 0.72} Z`}
          fill={color}
        />
      )
    }
    case 'different':
      return (
        <rect
          x={cx - 3.4}
          y={cy - 3.4}
          width={6.8}
          height={6.8}
          rx={1.2}
          transform={`rotate(45 ${cx} ${cy})`}
          fill={color}
        />
      )
    case 'unknown':
      return (
        <circle
          cx={cx}
          cy={cy}
          r={3.4}
          fill="none"
          stroke={color}
          strokeWidth={1.8}
          strokeDasharray="2 1.6"
        />
      )
  }
}

/** Pastille de légende : même forme que les points, dans un petit cadre SVG. */
function LevelGlyph({ level, color }: { level: ComparabilityLevel; color: string }) {
  return (
    <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true" className="shrink-0">
      {levelShape(level, 6, 6, color)}
    </svg>
  )
}

interface TooltipContentProps {
  /** Injecté par Recharts (clonage de l'élément). */
  active?: boolean
  payload?: ReadonlyArray<{ payload?: unknown }>
  theme: ChartTheme
  unit: string
}

/** Infobulle : date, valeur, exercice, placement et calibration du point. */
function ProgressTooltipContent({ active, payload, theme, unit }: TooltipContentProps) {
  const { t, i18n } = useTranslation()
  if (!active || payload === undefined || payload.length === 0) return null
  const row = (payload[0].payload ?? undefined) as ProgressChartRow | undefined
  if (row === undefined) return null

  const point = row.point
  const value = new Intl.NumberFormat(i18n.language, { maximumFractionDigits: 1 }).format(
    point.value,
  )

  return (
    <div
      className="rounded-lg border px-3 py-2 text-xs shadow-sm"
      style={{ backgroundColor: theme.tooltipBackground, borderColor: theme.border }}
    >
      <p className="font-medium" style={{ color: theme.foreground }}>
        {new Intl.DateTimeFormat(i18n.language, { dateStyle: 'medium' }).format(new Date(row.date))}
      </p>
      <p className="tabular-nums" style={{ color: theme.foreground }}>
        {value}
        {unit ? ` ${unit}` : ''}
      </p>
      <div className="mt-1 flex flex-col gap-0.5" style={{ color: theme.mutedForeground }}>
        <span>
          {t('comparison.progress.tooltip.exercise')} :{' '}
          {point.exerciseName ?? t('comparison.progress.tooltip.noExercise')}
        </span>
        <span>
          {t('comparison.progress.tooltip.placement')} :{' '}
          {point.setupName ?? t('comparison.progress.tooltip.placementUndeclared')}
        </span>
        <span>
          {point.calibrationApplicable
            ? t('comparison.progress.tooltip.calibrationApplicable')
            : t('comparison.progress.tooltip.calibrationNone')}
        </span>
      </div>
    </div>
  )
}

/** Carte « Progression » : filtres (indicateur, exercice, période), courbe par
 * niveaux de comparabilité et réserves du backend. */
export function ProgressChart({ athleteId, filters, onFilterChange }: ProgressChartProps) {
  const { t, i18n } = useTranslation()
  const chartTheme = useChartTheme()
  // `prefers-reduced-motion` : animation d'apparition de la courbe désactivée.
  const reducedMotion = useMediaQuery('(prefers-reduced-motion: reduce)')

  const progressQuery = useProgress(athleteId, toProgressQuery(filters))
  const exercisesQuery = useExerciseOptions()

  // Lignes du graphique : artefacts exclus, un point par niveau (mapping central).
  const rows = useMemo(
    () => progressChartPoints(progressQuery.data?.points ?? []),
    [progressQuery.data],
  )
  // Niveaux réellement présents dans les données (séries + légende stables).
  const presentLevels = useMemo(
    () => PROGRESS_LEVELS.filter((level) => rows.some((row) => row[level] !== undefined)),
    [rows],
  )
  const caveatItemsList = useMemo(
    () => caveatItems(progressQuery.data?.caveats ?? [], t),
    [progressQuery.data, t],
  )

  // Compte neuf : requête désactivée, jamais de squelette infini.
  const isPending = athleteId !== null && progressQuery.isPending
  const isError = progressQuery.isError
  const baselineDate = progressQuery.data?.baseline?.date ?? null

  const metricMeta =
    CHANNEL_METRICS.find((meta) => meta.id === filters.metricId) ?? CHANNEL_METRICS[0]
  const unit = metricMeta.unit
  const dateTick = (iso: string) =>
    new Intl.DateTimeFormat(i18n.language, { day: '2-digit', month: 'short' }).format(new Date(iso))

  return (
    <Card>
      <CardContent className="flex flex-col gap-4 p-4 sm:p-6">
        <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-3">
          <div className="min-w-0">
            <h2 className="text-subheading font-semibold tracking-tight">
              {t('comparison.progress.title')}
            </h2>
            <p className="mt-1 truncate text-sm text-muted-foreground">
              {t(`analytics.metrics.${filters.metricId}.label`)}
              {unit ? ` (${unit})` : ''} — {t('comparison.progress.description')}
            </p>
            {baselineDate !== null ? (
              <p className="mt-1 text-xs text-muted-foreground">
                {t('comparison.progress.baselineLabel', {
                  date: new Intl.DateTimeFormat(i18n.language, { dateStyle: 'medium' }).format(
                    new Date(baselineDate),
                  ),
                })}
              </p>
            ) : null}
          </div>

          {/* Filtres liés à l'URL (l'appelant écrit dans les paramètres de la page). */}
          <div className="flex flex-wrap items-end gap-3">
            <div className="flex flex-col gap-1">
              <span id="progress-select-metric" className="text-xs text-muted-foreground">
                {t('comparison.progress.metricLabel')}
              </span>
              <Select
                value={filters.metricId}
                onValueChange={(value) => onFilterChange({ metricId: value as MetricId })}
              >
                <SelectTrigger
                  aria-labelledby="progress-select-metric"
                  className="h-9 w-full min-w-36 sm:w-40"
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

            <div className="flex flex-col gap-1">
              <span id="progress-select-exercise" className="text-xs text-muted-foreground">
                {t('comparison.progress.exerciseLabel')}
              </span>
              <Select
                value={filters.exerciseId ?? ALL_EXERCISES}
                onValueChange={(value) =>
                  onFilterChange({ exerciseId: value === ALL_EXERCISES ? null : value })
                }
              >
                <SelectTrigger
                  aria-labelledby="progress-select-exercise"
                  className="h-9 w-full min-w-36 sm:w-44"
                >
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={ALL_EXERCISES}>
                    {t('comparison.progress.allExercises')}
                  </SelectItem>
                  {exercisesQuery.data?.results.map((exercise) => (
                    <SelectItem key={exercise.id} value={exercise.id}>
                      {exercise.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="flex flex-col gap-1">
              <label htmlFor="progress-filter-from" className="text-xs text-muted-foreground">
                {t('comparison.progress.fromLabel')}
              </label>
              <Input
                id="progress-filter-from"
                type="date"
                value={filters.from ?? ''}
                onChange={(event) => onFilterChange({ from: event.target.value || null })}
                className="h-9 w-36"
              />
            </div>

            <div className="flex flex-col gap-1">
              <label htmlFor="progress-filter-to" className="text-xs text-muted-foreground">
                {t('comparison.progress.toLabel')}
              </label>
              <Input
                id="progress-filter-to"
                type="date"
                value={filters.to ?? ''}
                onChange={(event) => onFilterChange({ to: event.target.value || null })}
                className="h-9 w-36"
              />
            </div>
          </div>
        </div>

        {isPending ? (
          <div className="flex h-72 flex-col gap-3" aria-hidden="true">
            <Skeleton className="h-full w-full" />
          </div>
        ) : isError ? (
          <ErrorState onRetry={() => void progressQuery.refetch()} />
        ) : rows.length === 0 ? (
          <EmptyState
            title={t('comparison.progress.emptyTitle')}
            message={t('comparison.progress.emptyMessage')}
          />
        ) : (
          <>
            <div className="h-72 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={rows} margin={{ top: 8, right: 8, left: -8, bottom: 0 }}>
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
                    // Marge sous la graduée la plus basse (même convention que F13).
                    padding={{ bottom: 12 }}
                    tick={{ fill: chartTheme.mutedForeground, fontSize: chartTheme.baseFontSize }}
                  />
                  <RechartsTooltip
                    cursor={{ stroke: chartTheme.border }}
                    content={<ProgressTooltipContent theme={chartTheme} unit={unit} />}
                  />
                  {/* Une série par niveau : le trait ne relie que les points du même
                      niveau (les autres valeurs de la ligne sont `undefined`). */}
                  {PROGRESS_LEVELS.map((level, index) => (
                    <Line
                      key={level}
                      type="monotone"
                      dataKey={level}
                      name={t(`common.comparability.${level}`)}
                      stroke={chartTheme.categorical[index]}
                      strokeWidth={2}
                      dot={(props) => {
                        const { cx, cy } = props
                        if (typeof cx !== 'number' || typeof cy !== 'number') return null
                        return levelShape(level, cx, cy, chartTheme.categorical[index])
                      }}
                      activeDot={false}
                      isAnimationActive={!reducedMotion}
                    />
                  ))}
                </LineChart>
              </ResponsiveContainer>
            </div>

            {/* Légende : niveaux présents dans les données (couleur + forme). */}
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs text-muted-foreground">
              <span>{t('comparison.progress.legendTitle')}</span>
              {presentLevels.map((level) => (
                <span key={level} className="inline-flex items-center gap-1.5">
                  <LevelGlyph
                    level={level}
                    color={chartTheme.categorical[PROGRESS_LEVELS.indexOf(level)]}
                  />
                  {t(`common.comparability.${level}`)}
                </span>
              ))}
            </div>
          </>
        )}

        {!isPending && !isError ? <CaveatList items={caveatItemsList} /> : null}
      </CardContent>
    </Card>
  )
}
