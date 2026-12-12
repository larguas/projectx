/**
 * F22 — Courbe du poids de corps.
 *
 * La série et la tendance viennent de l'endpoint de progression
 * (`GET /athletes/{id}/body-weight/progress/`) : points calculés côté
 * serveur, aucune agrégation ici. L'objectif éventuel est tracé en ligne de
 * référence pointillée (« goal line », à la openGym).
 */

import { useMemo } from 'react'
import {
  CartesianGrid,
  Line,
  LineChart,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip as RechartsTooltip,
  XAxis,
  YAxis,
} from 'recharts'
import { useTranslation } from 'react-i18next'

import { ChartCard } from '@/components/ChartCard'
import { useChartTheme } from '@/lib/chart-theme'

import type { BodyWeightProgress } from './bodyWeightApi'

interface WeightChartCardProps {
  /** Synthèse de progression (peut être `undefined` pendant le chargement). */
  progress: BodyWeightProgress | undefined
  /** État du corps de la carte (`ChartCard`). */
  state: 'loading' | 'error' | 'empty' | 'ready'
  onRetry?: () => void
  emptyMessage?: string
  emptyActionLabel?: string
  onEmptyAction?: () => void
}

export function WeightChartCard({
  progress,
  state,
  onRetry,
  emptyMessage,
  emptyActionLabel,
  onEmptyAction,
}: WeightChartCardProps) {
  const { t, i18n } = useTranslation()
  const chartTheme = useChartTheme()

  const points = useMemo(() => progress?.points ?? [], [progress])
  const target = progress?.target_weight_kg ?? null

  // Domaine borné par les données ET l'objectif (sinon la ligne de référence
  // peut tomber hors champ). Padding proportionnel, plancher 1 kg.
  const domain = useMemo<[number, number]>(() => {
    const values = points.map((point) => point.weight_kg)
    if (target !== null) values.push(target)
    if (values.length === 0) return [0, 100]
    const min = Math.min(...values)
    const max = Math.max(...values)
    const pad = Math.max(1, (max - min) * 0.15)
    return [min - pad, max + pad]
  }, [points, target])

  const dateTick = (iso: string) =>
    new Intl.DateTimeFormat(i18n.language, { day: '2-digit', month: 'short' }).format(new Date(iso))
  const tooltipDate = (iso: string) =>
    new Intl.DateTimeFormat(i18n.language, { dateStyle: 'medium' }).format(new Date(iso))
  const formatKg = (value: number) =>
    `${value.toLocaleString(i18n.language, { maximumFractionDigits: 1 })} kg`

  const weightLabel = t('bodyWeight.chart.weightLabel')
  const targetLabel = t('bodyWeight.chart.targetLabel')

  return (
    <ChartCard
      title={t('bodyWeight.chart.title')}
      description={t('bodyWeight.chart.description')}
      state={state}
      onRetry={onRetry}
      emptyMessage={emptyMessage}
      emptyActionLabel={emptyActionLabel}
      onEmptyAction={onEmptyAction}
      legend={[
        { label: weightLabel, swatchClass: 'bg-chart-1' },
        ...(target !== null ? [{ label: targetLabel, swatchClass: 'bg-muted-foreground' }] : []),
      ]}
      bodyClassName="h-72 w-full p-0"
    >
      <ResponsiveContainer width="100%" height="100%">
        <LineChart data={points} margin={{ top: 8, right: 8, left: -8, bottom: 0 }}>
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
            width={56}
            domain={domain}
            tickFormatter={(value: number) => `${Math.round(value)}`}
            tick={{ fill: chartTheme.mutedForeground, fontSize: chartTheme.baseFontSize }}
          />
          <RechartsTooltip
            cursor={{ stroke: chartTheme.border }}
            formatter={(value) => [formatKg(Number(value)), weightLabel]}
            labelFormatter={(label) => tooltipDate(String(label ?? ''))}
          />
          {target !== null ? (
            <ReferenceLine
              y={target}
              stroke={chartTheme.mutedForeground}
              strokeDasharray="6 4"
              label={{
                value: formatKg(target),
                position: 'insideTopRight',
                fill: chartTheme.mutedForeground,
                fontSize: chartTheme.baseFontSize,
              }}
            />
          ) : null}
          <Line
            type="monotone"
            dataKey="weight_kg"
            name={weightLabel}
            stroke={chartTheme.categorical[0]}
            strokeWidth={2}
            dot={{ r: 3, fill: chartTheme.categorical[0], strokeWidth: 0 }}
            activeDot={{ r: 4 }}
          />
        </LineChart>
      </ResponsiveContainer>
    </ChartCard>
  )
}
