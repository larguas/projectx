/**
 * F24 — Courbes de suivi des mensurations.
 *
 * UNE COURBE PAR POINT DE MESURE ET PAR CÔTÉ (un point bilatéral produit une
 * série par côté), TOUTES affichées par défaut : un popover à cases à cocher
 * choisit ce qui est comparé (par exemple biceps gauche + biceps droit, pour
 * voir la différence). Chaque série a sa teinte catégorielle (tokens du thème,
 * 14 teintes = le maximum du catalogue : 4 points du tronc + 5 bilatéraux × 2
 * côtés).
 *
 * Les points de chaque série ont leurs propres dates : les séries visibles sont
 * fusionnées par date (trous = `null`, la courbe les traverse). Les valeurs et
 * la fusion viennent de `GET …/progress/` (calculs 100 % serveur) — le frontend
 * n'agrège rien.
 */

import { useMemo, useState } from 'react'
import { ChevronDown, ListFilter } from 'lucide-react'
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
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Label } from '@/components/ui/label'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { useMediaQuery } from '@/hooks/useMediaQuery'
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
  /** Carte étirée (hauteur égale avec la carte voisine). */
  fill?: boolean
  onRetry?: () => void
  emptyMessage?: string
  emptyActionLabel?: string
  onEmptyAction?: () => void
}

/** Clé unique d'une série : `code` (tronc) ou `code:côté` (bilatéral). */
function seriesKey(series: MeasurementSiteSeries): string {
  return valueKey(series.site_code, asSide(series.side))
}

/** Ligne fusionnée : date + une valeur par clé de série (`null` = pas de point). */
interface MergedRow {
  date: string
  [seriesKey: string]: number | string
}

export function MeasurementsChartCard({
  progress,
  sites,
  state,
  fill = false,
  onRetry,
  emptyMessage,
  emptyActionLabel,
  onEmptyAction,
}: MeasurementsChartCardProps) {
  const { t, i18n } = useTranslation()
  const chartTheme = useChartTheme()
  // `prefers-reduced-motion` : animation d'apparition des courbes désactivée
  // (même convention que ProgressChart) — et captures e2e stables, sans tracé
  // pris en plein dessin.
  const reducedMotion = useMediaQuery('(prefers-reduced-motion: reduce)')

  // Séries masquées par l'utilisateur (tout est affiché par défaut). La clé est
  // (point, côté) ; l'assignation des teintes suit l'ordre SERVEUR (stable).
  const [hiddenKeys, setHiddenKeys] = useState<ReadonlySet<string>>(new Set())

  const series = useMemo(() => progress?.sites ?? [], [progress])
  const visible = useMemo(
    () => series.filter((candidate) => !hiddenKeys.has(seriesKey(candidate))),
    [series, hiddenKeys],
  )

  // Teinte catégorielle par série (ordre serveur : catalogue puis côté).
  const colorByKey = useMemo(() => {
    const map = new Map<string, string>()
    series.forEach((candidate, index) => {
      map.set(seriesKey(candidate), chartTheme.categorical[index % chartTheme.categorical.length])
    })
    return map
  }, [series, chartTheme])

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

  // Fusion par date des séries visibles (les dates diffèrent d'une série à
  // l'autre ; une série sans point à cette date laisse `null` — traversé).
  const rows = useMemo<MergedRow[]>(() => {
    const byDate = new Map<string, MergedRow>()
    for (const candidate of visible) {
      for (const point of candidate.points) {
        const row = byDate.get(point.date) ?? { date: point.date }
        row[seriesKey(candidate)] = point.value_cm
        byDate.set(point.date, row)
      }
    }
    return [...byDate.values()].sort((a, b) => a.date.localeCompare(b.date))
  }, [visible])

  // Domaine borné par les données VISIBLES : l'échelle suit les séries cochées,
  // donc comparer deux courbes proches (biceps gauche + droit) resserre l'axe
  // et garde les écarts de ~1 cm lisibles. Padding proportionnel avec un
  // plancher réduit (1 cm) pour ne pas gaspiller un domaine étroit ; une série
  // plate ne dégénère pas.
  const domain = useMemo<[number, number]>(() => {
    const values = visible.flatMap((candidate) => candidate.points.map((point) => point.value_cm))
    if (values.length === 0) return [0, 100]
    const min = Math.min(...values)
    const max = Math.max(...values)
    const pad = Math.max(1, (max - min) * 0.15)
    return [min - pad, max + pad]
  }, [visible])

  // Graduations « rondes » (0,5 / 1 / 2 / 5 / 10 / 20 / 50 cm) choisies pour
  // tenir ≤ 8 graduations : un domaine explicite ferait sinon poser des ticks
  // arbitraires aux bornes (« 114,8 », « 4,3 »). Sur une échelle resserrée
  // (biceps G + D) le pas de 0,5 cm garde les écarts de ~1 cm lisibles.
  const yTicks = useMemo<number[]>(() => {
    const [min, max] = domain
    const span = max - min
    const step = [0.5, 1, 2, 5, 10, 20, 50].find((candidate) => span / candidate <= 8) ?? 50
    const ticks: number[] = []
    for (let value = Math.ceil(min / step) * step; value <= max + 1e-9; value += step) {
      ticks.push(Number(value.toFixed(2)))
    }
    return ticks
  }, [domain])

  const toggle = (key: string) =>
    setHiddenKeys((previous) => {
      const next = new Set(previous)
      if (next.has(key)) next.delete(key)
      else next.add(key)
      return next
    })

  const dateTick = (iso: string) =>
    new Intl.DateTimeFormat(i18n.language, { day: '2-digit', month: 'short' }).format(new Date(iso))
  const tooltipDate = (iso: string) =>
    new Intl.DateTimeFormat(i18n.language, { dateStyle: 'medium' }).format(new Date(iso))
  const formatCm = (value: number) =>
    `${new Intl.NumberFormat(i18n.language, { maximumFractionDigits: 1 }).format(value)} cm`
  // Graduations : décimale seule quand l'échelle est serrée (écarts ~0,5 cm),
  // sinon entiers — évite « 31 » pour 31,5 sur un domaine étroit.
  const formatTick = (value: number) =>
    new Intl.NumberFormat(i18n.language, { maximumFractionDigits: 1 }).format(value)

  // Aucune courbe cochée : le corps passe en « vide » (message sans action —
  // le bouton « Courbes » reste disponible pour recomcher).
  const nothingVisible = state === 'ready' && visible.length === 0

  return (
    <ChartCard
      title={t('bodyMeasurements.chart.title')}
      description={t('bodyMeasurements.chart.description')}
      state={nothingVisible ? 'empty' : state}
      onRetry={onRetry}
      emptyMessage={nothingVisible ? t('bodyMeasurements.chart.noneSelected') : emptyMessage}
      emptyActionLabel={nothingVisible ? undefined : emptyActionLabel}
      onEmptyAction={nothingVisible ? undefined : onEmptyAction}
      fill={fill}
      legend={visible.map((candidate) => ({
        label: labelFor(candidate.site_code, candidate.side),
        swatchColor: colorByKey.get(seriesKey(candidate)),
      }))}
      actions={
        state === 'ready' && series.length > 0 ? (
          <Popover>
            <PopoverTrigger asChild>
              <Button variant="secondary" size="sm" className="gap-2 border border-input bg-card">
                <ListFilter aria-hidden className="size-4" />
                {t('bodyMeasurements.chart.curvesAction')}
                <span className="text-xs tabular-nums text-muted-foreground">
                  {visible.length}/{series.length}
                </span>
                <ChevronDown aria-hidden className="size-3.5 text-muted-foreground" />
              </Button>
            </PopoverTrigger>
            <PopoverContent align="end" className="p-2">
              <p className="px-2 pb-1.5 text-xs font-medium text-muted-foreground">
                {t('bodyMeasurements.chart.curvesListLabel')}
              </p>
              <ul
                className="max-h-72 overflow-y-auto"
                aria-label={t('bodyMeasurements.chart.curvesAction')}
              >
                {series.map((candidate, index) => {
                  const key = seriesKey(candidate)
                  const id = `curve-toggle-${index}`
                  return (
                    <li key={key}>
                      <Label
                        htmlFor={id}
                        className="flex cursor-pointer items-center gap-2.5 rounded-md px-2 py-1.5 font-normal hover:bg-accent"
                      >
                        <Checkbox
                          id={id}
                          checked={!hiddenKeys.has(key)}
                          onCheckedChange={() => toggle(key)}
                        />
                        <span
                          aria-hidden="true"
                          className="size-2.5 shrink-0 rounded-full"
                          style={{ backgroundColor: colorByKey.get(key) }}
                        />
                        <span className="truncate">
                          {labelFor(candidate.site_code, candidate.side)}
                        </span>
                      </Label>
                    </li>
                  )
                })}
              </ul>
            </PopoverContent>
          </Popover>
        ) : undefined
      }
      bodyClassName="w-full p-0"
    >
      <ResponsiveContainer width="100%" height="100%">
        <LineChart data={rows} margin={{ top: 8, right: 8, left: -8, bottom: 0 }}>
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
            ticks={yTicks}
            tickFormatter={formatTick}
            tick={{ fill: chartTheme.mutedForeground, fontSize: chartTheme.baseFontSize }}
          />
          <RechartsTooltip
            cursor={{ stroke: chartTheme.border }}
            formatter={(value, name) => [formatCm(Number(value)), String(name ?? '')]}
            labelFormatter={(label) => tooltipDate(String(label ?? ''))}
          />
          {visible.map((candidate) => {
            const color = colorByKey.get(seriesKey(candidate))
            return (
              <Line
                key={seriesKey(candidate)}
                type="monotone"
                dataKey={seriesKey(candidate)}
                name={labelFor(candidate.site_code, candidate.side)}
                stroke={color}
                strokeWidth={2}
                connectNulls
                isAnimationActive={!reducedMotion}
                dot={{ r: 2.5, fill: color, strokeWidth: 0 }}
                activeDot={{ r: 4 }}
              />
            )
          })}
        </LineChart>
      </ResponsiveContainer>
    </ChartCard>
  )
}
