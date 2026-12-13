/**
 * F24 — Courbes de suivi des mensurations.
 *
 * Sélecteur de point ET DE CÔTÉ (uniquement les séries avec données — un
 * point bilatéral produit une série par côté, chacune avec sa propre courbe)
 * + courbe cm/temps (pattern `WeightChartCard`) + badge delta serveur (▲/▼ cm
 * vs la saisie précédente — calculé côté backend, aucune agrégation ici). Le
 * sens de la variation n'est pas interprété : aucune couleur « bien/mal »,
 * juste la direction.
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

import { asSide, valueKey } from './measurement-points'
import type { MeasurementProgress, MeasurementSite, MeasurementSiteSeries } from './measurementsApi'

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

/** Clé unique d'une série : `code` (tronc) ou `code:côté` (bilatéral). */
function seriesKey(series: MeasurementSiteSeries): string {
  return valueKey(series.site_code, asSide(series.side))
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

  // Série suivie : choix utilisateur, sinon la première du catalogue avec
  // données (ordre serveur : catalogue puis côté gauche/droite).
  const [selectedKey, setSelectedKey] = useState<string | null>(null)
  const series = progress?.sites ?? []
  const selected = series.find((candidate) => seriesKey(candidate) === selectedKey) ?? series[0]

  // Libellé d'une série : point (+ côté pour les points bilatéraux).
  const labelFor = (siteCode: string, side: string): string => {
    const site = sites?.find((candidate) => candidate.code === siteCode)
    const base =
      site === undefined ? siteCode : i18n.language.startsWith('en') ? site.label_en : site.label_fr
    if (side === '') return base
    const inline =
      side === 'left'
        ? t('bodyMeasurements.sides.leftInline')
        : t('bodyMeasurements.sides.rightInline')
    return `${base} (${inline})`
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
          : [
              {
                label: labelFor(selected.site_code, selected.side),
                swatchClass: 'bg-chart-1',
              },
            ]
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
            <Select
              value={selected === undefined ? '' : seriesKey(selected)}
              onValueChange={setSelectedKey}
            >
              <SelectTrigger
                aria-label={t('bodyMeasurements.chart.siteLabel')}
                className="h-9 w-48"
              >
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {series.map((candidate) => (
                  <SelectItem key={seriesKey(candidate)} value={seriesKey(candidate)}>
                    {labelFor(candidate.site_code, candidate.side)}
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
