/**
 * Graphes « temps de séance » (F10 récapitulatif + F11 onglet Analyse).
 *
 * Recharts, couleurs résolues depuis les tokens (`useChartTheme` / `withAlpha`)
 * — aucune couleur en dur. Les données viennent de `segments` du récapitulatif
 * (`GET /sessions/{id}/workout-summary/`) : le backend déduplique les tours de
 * circuit et calcule écarts / tolérance — le frontend affiche, ne recalcule
 * rien. Valeurs NULLABLES = « non mesuré » : jamais de zéro inventé (les
 * info-bulles le disent, les graphes ne sont rendus que s'il y a de la donnée).
 * Animations coupées sous `prefers-reduced-motion`.
 *
 * Libellés : axe = libellé COURT (« Série 2 »), info-bulles et axe vertical du
 * graphe travail/repos = libellé COMPLET (« Série 2 · Curl » — un plan à
 * plusieurs exercices numérote ses séries à partir de 1 sur chaque ligne).
 */

import type { ReactNode } from 'react'
import {
  Bar,
  BarChart,
  CartesianGrid,
  ComposedChart,
  Legend,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip as RechartsTooltip,
  XAxis,
  YAxis,
} from 'recharts'
import { useTranslation } from 'react-i18next'

import type { components } from '@/api/schema'
import { useMediaQuery } from '@/hooks/useMediaQuery'
import { useChartTheme, withAlpha } from '@/lib/chart-theme'

import { formatClockSeconds, segmentLabel, segmentTitle } from './format'

type SummarySegment = components['schemas']['SummarySegment']

/** Ligne de graphe : libellés localisés (court / complet) + segment source. */
interface SegmentRow {
  label: string
  title: string
  segment: SummarySegment
}

/** Props communes aux graphes : segments + noms d'exercice par ligne de plan. */
interface ChartProps {
  segments: readonly SummarySegment[]
  rowNames?: ReadonlyMap<number, string>
}

/** Coque d'info-bulle commune (même style que les cartes du tableau de bord). */
function TooltipShell({ children }: { children: ReactNode }) {
  return (
    <div className="flex flex-col gap-1 rounded-lg border border-border bg-card px-3 py-2 text-xs shadow-sm">
      {children}
    </div>
  )
}

/** « non mesuré » ou horloge `mm:ss` — les NULL du backend ne deviennent jamais 0. */
function useClockOrNotMeasured() {
  const { t } = useTranslation()
  return (value: number | null): string =>
    value == null ? t('sessionTime.notMeasured') : formatClockSeconds(value)
}

/** Écart signé en secondes : « +30 s » / « −15 s » / « 0 s ». */
function formatGapSeconds(gap: number): string {
  const sign = gap > 0 ? '+' : gap < 0 ? '−' : ''
  return `${sign}${Math.abs(Math.round(gap))} s`
}

interface TooltipProps<T> {
  active?: boolean
  payload?: ReadonlyArray<{ payload: T }>
}

/** Info-bulle « travail et repos » : réel + prescrit + écart (NULL → non mesuré). */
function WorkRestTooltip({ active, payload }: TooltipProps<SegmentRow>) {
  const { t } = useTranslation()
  const clock = useClockOrNotMeasured()
  const row = payload?.[0]?.payload
  if (!active || !row) return null
  const { segment } = row
  return (
    <TooltipShell>
      <span className="font-medium">{row.title}</span>
      <span>
        {t('sessionTime.charts.work')} : {clock(segment.work_seconds)}
      </span>
      <span>
        {t('sessionTime.charts.restTaken')} : {clock(segment.rest_taken_seconds)}
      </span>
      <span className="text-muted-foreground">
        {t('sessionTime.charts.restPrescribed')} : {clock(segment.rest_prescribed_seconds)}
      </span>
      {segment.rest_gap_seconds != null ? (
        <span className="text-muted-foreground">
          {t('sessionTime.charts.gapLabel')} : {formatGapSeconds(segment.rest_gap_seconds)}
        </span>
      ) : null}
    </TooltipShell>
  )
}

/** Info-bulle « repos prescrit vs pris ». */
function AdherenceTooltip({ active, payload }: TooltipProps<SegmentRow>) {
  const { t } = useTranslation()
  const clock = useClockOrNotMeasured()
  const row = payload?.[0]?.payload
  if (!active || !row) return null
  const { segment } = row
  return (
    <TooltipShell>
      <span className="font-medium">{row.title}</span>
      <span className="text-muted-foreground">
        {t('sessionTime.charts.restPrescribed')} : {clock(segment.rest_prescribed_seconds)}
      </span>
      <span>
        {t('sessionTime.charts.restTaken')} : {clock(segment.rest_taken_seconds)}
      </span>
      {segment.rest_gap_seconds != null ? (
        <span className="text-muted-foreground">
          {t('sessionTime.charts.gapLabel')} : {formatGapSeconds(segment.rest_gap_seconds)}
        </span>
      ) : null}
    </TooltipShell>
  )
}

/** Info-bulle « réel vs cible » (reps ou secondes selon la métrique). */
function TargetTooltip({
  active,
  payload,
  unit,
}: TooltipProps<SegmentRow> & { unit: 'reps' | 'seconds' }) {
  const { t } = useTranslation()
  const row = payload?.[0]?.payload
  if (!active || !row) return null
  const { segment } = row
  const actual = unit === 'reps' ? segment.reps_actual : segment.seconds_actual
  const target = unit === 'reps' ? segment.reps_target : segment.seconds_target
  const format = (value: number | null): string =>
    value == null ? t('sessionTime.notMeasured') : String(value)
  return (
    <TooltipShell>
      <span className="font-medium">{row.title}</span>
      <span>
        {t('sessionTime.charts.actual')} : {format(actual)}
      </span>
      <span className="text-muted-foreground">
        {t('sessionTime.charts.target')} : {format(target)}
      </span>
    </TooltipShell>
  )
}

/** Info-bulle « rythme » : durée de travail du segment. */
function PaceTooltip({ active, payload }: TooltipProps<SegmentRow>) {
  const { t } = useTranslation()
  const clock = useClockOrNotMeasured()
  const row = payload?.[0]?.payload
  if (!active || !row) return null
  return (
    <TooltipShell>
      <span className="font-medium">{row.title}</span>
      <span>
        {t('sessionTime.charts.pace')} : {clock(row.segment.work_seconds)}
      </span>
    </TooltipShell>
  )
}

/**
 * Barres empilées horizontales : temps de travail + repos réellement pris par
 * série/tour. Le repos prescrit est dans l'info-bulle (pas de marqueur par
 * barre — le comparatif visuel prescrit/pris a son propre graphe en variant
 * `full`). Les segments sans AUCUNE mesure temps sont exclus (pas de rangée
 * vide inventée). Axe vertical : libellé complet (les rangées s'empilent, pas
 * de collision possible).
 */
export function WorkRestChart({ segments, rowNames }: ChartProps) {
  const { t } = useTranslation()
  const theme = useChartTheme()
  const reducedMotion = useMediaQuery('(prefers-reduced-motion: reduce)')

  const data: SegmentRow[] = segments
    .filter((segment) => segment.work_seconds != null || segment.rest_taken_seconds != null)
    .map((segment) => ({
      label: segmentLabel(segment, t),
      title: segmentTitle(segment, t, rowNames),
      segment,
    }))

  return (
    <ResponsiveContainer width="100%" height="100%">
      <BarChart
        data={data.map((row) => ({
          ...row,
          work: row.segment.work_seconds ?? 0,
          rest: row.segment.rest_taken_seconds ?? 0,
        }))}
        layout="vertical"
        margin={{ top: 4, right: 8, left: 4, bottom: 0 }}
        barCategoryGap="25%"
      >
        <CartesianGrid horizontal={false} stroke={theme.grid} />
        <XAxis
          type="number"
          tickLine={false}
          axisLine={false}
          tickFormatter={formatClockSeconds}
          tick={{ fill: theme.mutedForeground, fontSize: theme.baseFontSize * 0.75 }}
        />
        <YAxis
          type="category"
          dataKey="title"
          width={132}
          tickLine={false}
          axisLine={false}
          tick={{ fill: theme.mutedForeground, fontSize: theme.baseFontSize * 0.75 }}
        />
        <RechartsTooltip
          cursor={{ fill: withAlpha(theme.mutedForeground, 0.08) }}
          content={<WorkRestTooltip />}
        />
        <Legend
          wrapperStyle={{ fontSize: theme.baseFontSize * 0.75 }}
          iconSize={10}
          iconType="circle"
        />
        <Bar
          dataKey="work"
          name={t('sessionTime.charts.work')}
          stackId="temps"
          fill={theme.categorical[0]}
          isAnimationActive={!reducedMotion}
        />
        <Bar
          dataKey="rest"
          name={t('sessionTime.charts.restTaken')}
          stackId="temps"
          fill={theme.categorical[1]}
          radius={[0, 4, 4, 0]}
          isAnimationActive={!reducedMotion}
        />
      </BarChart>
    </ResponsiveContainer>
  )
}

/**
 * Barres groupées verticales : repos prescrit vs réellement pris par série/tour
 * (segments à repos mesuré uniquement). Teinte neutre = prescrit, même teinte
 * que le « repos pris » du graphe empilé (cohérence des couleurs). Axe :
 * libellé court (pas de place horizontale), info-bulle complète.
 */
export function RestAdherenceChart({ segments, rowNames }: ChartProps) {
  const { t } = useTranslation()
  const theme = useChartTheme()
  const reducedMotion = useMediaQuery('(prefers-reduced-motion: reduce)')

  const data: SegmentRow[] = segments
    .filter((segment) => segment.rest_taken_seconds != null)
    .map((segment) => ({
      label: segmentLabel(segment, t),
      title: segmentTitle(segment, t, rowNames),
      segment,
    }))

  return (
    <ResponsiveContainer width="100%" height="100%">
      <BarChart
        data={data.map((row) => ({
          ...row,
          prescribed: row.segment.rest_prescribed_seconds,
          taken: row.segment.rest_taken_seconds ?? 0,
        }))}
        margin={{ top: 4, right: 8, left: -12, bottom: 0 }}
        barCategoryGap="25%"
      >
        <CartesianGrid vertical={false} stroke={theme.grid} />
        <XAxis
          dataKey="label"
          tickLine={false}
          axisLine={false}
          minTickGap={12}
          tick={{ fill: theme.mutedForeground, fontSize: theme.baseFontSize * 0.75 }}
        />
        <YAxis
          tickLine={false}
          axisLine={false}
          width={48}
          tickFormatter={formatClockSeconds}
          tick={{ fill: theme.mutedForeground, fontSize: theme.baseFontSize * 0.75 }}
        />
        <RechartsTooltip
          cursor={{ fill: withAlpha(theme.mutedForeground, 0.08) }}
          content={<AdherenceTooltip />}
        />
        <Legend
          wrapperStyle={{ fontSize: theme.baseFontSize * 0.75 }}
          iconSize={10}
          iconType="circle"
        />
        <Bar
          dataKey="prescribed"
          name={t('sessionTime.charts.restPrescribed')}
          fill={withAlpha(theme.mutedForeground, 0.35)}
          radius={[4, 4, 0, 0]}
          isAnimationActive={!reducedMotion}
        />
        <Bar
          dataKey="taken"
          name={t('sessionTime.charts.restTaken')}
          fill={theme.categorical[1]}
          radius={[4, 4, 0, 0]}
          isAnimationActive={!reducedMotion}
        />
      </BarChart>
    </ResponsiveContainer>
  )
}

/**
 * Réel vs cible par série/tour : barres (réel) + ligne pointillée (cible).
 * Métrique au choix — reps (force) ou secondes tenues (isométrique) ; la
 * section n'affiche que les métriques présents dans les données. Cible NULL
 * (série « max ») : pas de point de ligne — le réel reste visible.
 */
export function SegmentTargetChart({
  segments,
  rowNames,
  metric,
}: ChartProps & { metric: 'reps' | 'seconds' }) {
  const { t } = useTranslation()
  const theme = useChartTheme()
  const reducedMotion = useMediaQuery('(prefers-reduced-motion: reduce)')

  const data: SegmentRow[] = segments
    .filter((segment) =>
      metric === 'reps'
        ? segment.reps_actual != null || segment.reps_target != null
        : segment.seconds_actual != null || segment.seconds_target != null,
    )
    .map((segment) => ({
      label: segmentLabel(segment, t),
      title: segmentTitle(segment, t, rowNames),
      segment,
    }))

  return (
    <ResponsiveContainer width="100%" height="100%">
      <ComposedChart
        data={data.map((row) => ({
          ...row,
          actual: metric === 'reps' ? row.segment.reps_actual : row.segment.seconds_actual,
          target: metric === 'reps' ? row.segment.reps_target : row.segment.seconds_target,
        }))}
        margin={{ top: 4, right: 8, left: -12, bottom: 0 }}
        barCategoryGap="25%"
      >
        <CartesianGrid vertical={false} stroke={theme.grid} />
        <XAxis
          dataKey="label"
          tickLine={false}
          axisLine={false}
          minTickGap={12}
          tick={{ fill: theme.mutedForeground, fontSize: theme.baseFontSize * 0.75 }}
        />
        <YAxis
          allowDecimals={false}
          tickLine={false}
          axisLine={false}
          width={40}
          tick={{ fill: theme.mutedForeground, fontSize: theme.baseFontSize * 0.75 }}
        />
        <RechartsTooltip
          cursor={{ fill: withAlpha(theme.mutedForeground, 0.08) }}
          content={<TargetTooltip unit={metric} />}
        />
        <Legend
          wrapperStyle={{ fontSize: theme.baseFontSize * 0.75 }}
          iconSize={10}
          iconType="circle"
        />
        <Bar
          dataKey="actual"
          name={t('sessionTime.charts.actual')}
          fill={theme.categorical[0]}
          radius={[4, 4, 0, 0]}
          isAnimationActive={!reducedMotion}
        />
        <Line
          dataKey="target"
          name={t('sessionTime.charts.target')}
          stroke={theme.mutedForeground}
          strokeWidth={1.5}
          strokeDasharray="5 4"
          dot={{ r: 3, fill: theme.mutedForeground, strokeWidth: 0 }}
          isAnimationActive={!reducedMotion}
        />
      </ComposedChart>
    </ResponsiveContainer>
  )
}

/**
 * Rythme de la séance : durée de travail de chaque série/tour dans l'ordre
 * (segments à chrono mesuré uniquement). Un ralentissement en fin de séance
 * est un indicateur INDIRECT de fatigue — la mention vit dans la carte.
 */
export function SegmentPaceChart({ segments, rowNames }: ChartProps) {
  const { t } = useTranslation()
  const theme = useChartTheme()
  const reducedMotion = useMediaQuery('(prefers-reduced-motion: reduce)')

  const data: SegmentRow[] = segments
    .filter((segment) => segment.work_seconds != null)
    .map((segment) => ({
      label: segmentLabel(segment, t),
      title: segmentTitle(segment, t, rowNames),
      segment,
    }))

  return (
    <ResponsiveContainer width="100%" height="100%">
      <LineChart
        data={data.map((row) => ({ ...row, work: row.segment.work_seconds ?? 0 }))}
        margin={{ top: 4, right: 8, left: -12, bottom: 0 }}
      >
        <CartesianGrid vertical={false} stroke={theme.grid} />
        <XAxis
          dataKey="label"
          tickLine={false}
          axisLine={false}
          minTickGap={12}
          tick={{ fill: theme.mutedForeground, fontSize: theme.baseFontSize * 0.75 }}
        />
        <YAxis
          tickLine={false}
          axisLine={false}
          width={48}
          tickFormatter={formatClockSeconds}
          tick={{ fill: theme.mutedForeground, fontSize: theme.baseFontSize * 0.75 }}
        />
        <RechartsTooltip
          cursor={{ stroke: withAlpha(theme.mutedForeground, 0.2) }}
          content={<PaceTooltip />}
        />
        <Line
          dataKey="work"
          name={t('sessionTime.charts.pace')}
          stroke={theme.categorical[0]}
          strokeWidth={2}
          dot={{ r: 3, fill: theme.categorical[0], strokeWidth: 0 }}
          isAnimationActive={!reducedMotion}
        />
      </LineChart>
    </ResponsiveContainer>
  )
}
