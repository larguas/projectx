/**
 * F24 — Courbes de suivi des mensurations.
 *
 * Sélecteur de point (uniquement les points avec données) + courbe cm/temps
 * (pattern `WeightChartCard`) + badge delta serveur (▲/▼ cm vs la séance
 * précédente — calculé côté backend, aucune agrégation ici). Le sens de la
 * variation n'est pas interprété : aucune couleur « bien/mal », juste la
 * direction.
 */

import { useMemo, useState } from 'react'
import { ArrowDown, ArrowUp, Minus } from 'lucide-react'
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

import { ChartCard } from '@/components/ChartCard'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { useChartTheme } from '@/lib/chart-theme'

import type { MeasurementProgress, MeasurementSite } from './measurementsApi'

interface MeasurementsChartCardProps {
  /** Synthèse de progression (peut être `undefined` pendant le chargement). */
  progress: MeasurementProgress | undefined
  /** Catalogue (libellés des points) ; `undefined` = chargement. */
  sites: MeasurementSite[] | undefined
  /** État du corps de la carte (`ChartCard`). */
  state: 'loading' | 'error' | 'empty' | 'ready'
  onRetry?: () => void
  emptyMessage?: string
  emptyActionLabel?: string
  onEmptyAction?: () => void
}

export function MeasurementsChartCard({
  progress,
  sites,
  state,
  onRetry,
  emptyMessage,
  emptyActionLabel,
  onEmptyAction,
}: MeasurementsChartCardProps) {
  const { t, i18n } = useTranslation()
  const chartTheme = useChartTheme()

  // Point suivi : choix utilisateur, sinon le premier du catalogue avec données.
  const [selectedCode, setSelectedCode] = useState<string | null>(null)
  const series = progress?.sites ?? []
  const selected = series.find((candidate) => candidate.site_code === selectedCode) ?? series[0]

  const labelFor = (code: string): string => {
    const site = sites?.find((candidate) => candidate.code === code)
    if (site === undefined) return code
    return i18n.language.startsWith('en') ? site.label_en : site.label_fr
  }

  const points = useMemo(() => selected?.points ?? [], [selected])

  // Domaine borné par les données, padding proportionnel, plancher 2 cm.
  const domain = useMemo<[number, number]>(() => {
    if (points.length === 0) return [0, 100]
    const values = points.map((point) => point.value_cm)
    const min = Math.min(...values)
    const max = Math.max(...values)
    const pad = Math.max(2, (max - min) * 0.15)
    return [min - pad, max + pad]
  }, [points])

  const dateTick = (iso: string) =>
    new Intl.DateTimeFormat(i18n.language, { day: '2-digit', month: 'short' }).format(new Date(iso))
  const tooltipDate = (iso: string) =>
    new Intl.DateTimeFormat(i18n.language, { dateStyle: 'medium' }).format(new Date(iso))
  const formatCm = (value: number) =>
    `${new Intl.NumberFormat(i18n.language, { maximumFractionDigits: 1 }).format(value)} cm`

  const delta = selected?.delta_cm ?? null
  const DeltaIcon = delta === null ? null : delta > 0 ? ArrowUp : delta < 0 ? ArrowDown : Minus

  return (
    <ChartCard
      title={t('bodyMeasurements.chart.title')}
      description={t('bodyMeasurements.chart.description')}
      state={state}
      onRetry={onRetry}
      emptyMessage={emptyMessage}
      emptyActionLabel={emptyActionLabel}
      onEmptyAction={onEmptyAction}
      legend={
        selected === undefined
          ? []
          : [{ label: labelFor(selected.site_code), swatchClass: 'bg-chart-1' }]
      }
      actions={
        state === 'ready' && series.length > 0 ? (
          <div className="flex items-center gap-2">
            {delta !== null && DeltaIcon !== null ? (
              <span className="inline-flex items-center gap-1 rounded-full bg-muted px-2 py-0.5 text-xs font-medium tabular-nums text-muted-foreground">
                <DeltaIcon aria-hidden className="size-3.5" />
                {formatCm(Math.abs(delta))}
              </span>
            ) : null}
            <Select value={selected?.site_code ?? ''} onValueChange={setSelectedCode}>
              <SelectTrigger
                aria-label={t('bodyMeasurements.chart.siteLabel')}
                className="h-9 w-40"
              >
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {series.map((candidate) => (
                  <SelectItem key={candidate.site_code} value={candidate.site_code}>
                    {labelFor(candidate.site_code)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        ) : undefined
      }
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
            formatter={(value) => [formatCm(Number(value)), t('bodyMeasurements.chart.valueLabel')]}
            labelFormatter={(label) => tooltipDate(String(label ?? ''))}
          />
          <Line
            type="monotone"
            dataKey="value_cm"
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
