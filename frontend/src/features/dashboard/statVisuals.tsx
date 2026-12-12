/**
 * F13 — Micro-graphiques des cartes statistiques du tableau de bord.
 *
 * Petits graphiques purs (SVG / divs), sans dépendance lourde : ils vivent
 * dans `StatCard` en bas de carte, avec une hauteur courte et une teinte à
 * partir des tokens de graphiques (`useChartTheme`). Le contenu sémantique
 * (valeur, libellé) reste porté par le texte de la carte.
 *
 * Interaction unifiée : chaque graphique porte des contrôles focalisables
 * (boutons) qui affichent une info-bulle « chip » ancrée au graphique au
 * survol ou à la tabulation — date, séances, durée ou µV au point visé.
 */

import type * as React from 'react'
import { useId, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'

import { formatTotalSeconds } from '@/features/sessions/format'
import { useChartTheme, withAlpha } from '@/lib/chart-theme'

/** Date en libellé localisé (« 24 nov. 2026 ») ; tolère `date` (YYYY-MM-DD, UTC)
 * et `date-time` (ISO). Une valeur illisible retombe sur la source brute. */
function dateLabel(iso: string, locale: string): string {
  try {
    const date = /^\d{4}-\d{2}-\d{2}$/.test(iso) ? new Date(`${iso}T00:00:00Z`) : new Date(iso)
    if (Number.isNaN(date.getTime())) return iso
    return new Intl.DateTimeFormat(locale, { dateStyle: 'medium' }).format(date)
  } catch {
    return iso
  }
}

/** Nombre localisé plafonné à une décimale (µV). */
function formatValue(value: number, locale: string): string {
  return new Intl.NumberFormat(locale, { maximumFractionDigits: 1 }).format(value)
}

/** Un jour d'activité (`daily_activity.days`). */
type ActivityDay = { date: string; session_count: number; duration_s: number }

/** Une unité de tendance (`muscles.groups[].trend[]`). */
type TrendPoint = { date: string; value: number }

const MAX_BAR_HEIGHT_PX = 44
const AREA_WIDTH = 100
const AREA_HEIGHT = 44

/** Position d'une aire par rapport au curseur (indice du point le plus proche). */
function nearestPointIndex(points: readonly { x: number }[], x: number): number {
  let best = 0
  let bestDist = Number.POSITIVE_INFINITY
  points.forEach((point, index) => {
    const distance = Math.abs(point.x - x)
    if (distance < bestDist) {
      bestDist = distance
      best = index
    }
  })
  return best
}

/** Plage de centrage de la chip horizontalement (%). */
function clampChipLeft(x: number): number {
  return Math.min(72, Math.max(28, x))
}

/** Info-bulle « chip » flottante, ancrée dans la bande réservée au-dessus du
 * graphique (aucun élément du contenu n'est masqué). */
function ChartChip({
  children,
  style,
}: {
  children: React.ReactNode
  style?: React.CSSProperties
}) {
  return (
    <span
      aria-hidden="true"
      className="pointer-events-none absolute top-0 left-1/2 z-10 -translate-x-1/2 whitespace-nowrap rounded-md border border-border bg-card px-2 py-1 leading-tight text-foreground shadow-sm"
      style={style}
    >
      {children}
    </span>
  )
}

const CHIP_TEXT = 'block text-[10px] leading-tight'

/** Bande réservée pour l'info-bulle (espace vertical garanti au-dessus du graphe). */
const CHIP_BAND_CLASS = 'pt-8'

/** Barres verticales d'activité quotidienne — le max est surligné. */
export function DayBars({ days, className }: { days: readonly ActivityDay[]; className?: string }) {
  const theme = useChartTheme()
  const { t, i18n } = useTranslation()
  const [hover, setHover] = useState<number | null>(null)
  const max = Math.max(0, ...days.map((day) => day.session_count))
  const allEmpty = max === 0
  const accent = theme.categorical[0] ?? '#a3e635'

  if (days.length === 0) return <div className={`h-12 ${className ?? ''}`} />

  const hoveredDay = hover !== null ? days[hover] : null

  return (
    <div className={`relative ${CHIP_BAND_CLASS} ${className ?? ''}`}>
      <div className="flex h-12 items-end gap-1">
        {days.map((day, index) => {
          const height =
            allEmpty || day.session_count <= 0
              ? 3
              : Math.max(12, (day.session_count / max) * MAX_BAR_HEIGHT_PX)
          const color =
            allEmpty || day.session_count <= 0
              ? withAlpha(theme.mutedForeground, 0.35)
              : day.session_count === max
                ? accent
                : withAlpha(accent, 0.35 + 0.45 * (day.session_count / max))
          const sessionsText = t('appDashboard.dailyActivity.sessions', {
            count: day.session_count,
          })
          return (
            <button
              key={day.date}
              type="button"
              aria-label={`${dateLabel(day.date, i18n.language)} — ${sessionsText}`}
              onMouseEnter={() => setHover(index)}
              onMouseLeave={() => setHover(null)}
              onFocus={() => setHover(index)}
              onBlur={() => setHover(null)}
              className="flex h-full min-w-0 flex-1 cursor-default flex-col items-center justify-end rounded-sm focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
            >
              <div
                aria-hidden="true"
                className="w-full rounded-sm"
                style={{ backgroundColor: color, height: `${height}px` }}
              />
            </button>
          )
        })}
      </div>
      {hoveredDay && hover !== null && (
        <ChartChip
          style={{
            left: `${clampChipLeft(((hover + 0.5) / days.length) * 100)}%`,
          }}
        >
          <span className={`${CHIP_TEXT} font-medium`}>
            {dateLabel(hoveredDay.date, i18n.language)}
          </span>
          <span className={`${CHIP_TEXT} text-muted-foreground`}>
            {t('appDashboard.dailyActivity.sessions', { count: hoveredDay.session_count })} ·{' '}
            {formatTotalSeconds(hoveredDay.duration_s, t)}
          </span>
        </ChartChip>
      )}
    </div>
  )
}

/** Deux barres comparatives « période actuelle vs période précédente ». */
export function WindowComparison({
  current,
  previous,
  currentLabel,
  previousLabel,
  currentCaption,
  previousCaption,
  className,
}: {
  current: number
  previous: number
  currentLabel: string
  previousLabel: string
  currentCaption: string
  previousCaption: string
  className?: string
}) {
  const theme = useChartTheme()
  const { t } = useTranslation()
  const [hover, setHover] = useState<number | null>(null)
  const accent = theme.categorical[0] ?? '#a3e635'
  const max = Math.max(current, previous, 1)

  const rows = [
    { label: currentLabel, count: current, caption: currentCaption, color: accent },
    {
      label: previousLabel,
      count: previous,
      caption: previousCaption,
      color: withAlpha(theme.mutedForeground, 0.45),
    },
  ]

  const hoveredRow = hover !== null ? rows[hover] : null

  return (
    <div className={`relative ${CHIP_BAND_CLASS} ${className ?? ''}`}>
      <div className="flex w-full flex-col gap-1.5">
        {rows.map((row, index) => {
          const width = row.count > 0 ? Math.max(4, (row.count / max) * 100) : 0
          return (
            <button
              key={row.label}
              type="button"
              onMouseEnter={() => setHover(index)}
              onMouseLeave={() => setHover(null)}
              onFocus={() => setHover(index)}
              onBlur={() => setHover(null)}
              className="flex cursor-default items-center gap-2 rounded-sm focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
            >
              <span className="w-[4.5rem] shrink-0 truncate text-[10px] font-medium text-muted-foreground">
                {row.label}
              </span>
              <span className="sr-only">
                {t('appDashboard.dailyActivity.sessions', { count: row.count })}
              </span>
              <div className="h-2 min-w-0 flex-1 overflow-hidden rounded-full bg-muted/60">
                <div
                  aria-hidden="true"
                  className="h-full rounded-full"
                  style={{ width: `${width}%`, backgroundColor: row.color }}
                />
              </div>
            </button>
          )
        })}
      </div>
      {hoveredRow && (
        <ChartChip style={{ left: '50%' }}>
          <span className={`${CHIP_TEXT} font-medium`}>
            {t('appDashboard.dailyActivity.sessions', { count: hoveredRow.count })}
          </span>
          <span className={`${CHIP_TEXT} text-muted-foreground`}>{hoveredRow.caption}</span>
        </ChartChip>
      )}
    </div>
  )
}

/** Aire miniature (14 jours) — durée quotidienne en secondes. */
export function DurationArea({
  days,
  className,
}: {
  days: readonly ActivityDay[]
  className?: string
}) {
  const theme = useChartTheme()
  const { t, i18n } = useTranslation()
  const id = useId()
  const accent = theme.categorical[0] ?? '#a3e635'
  const wrapperRef = useRef<HTMLButtonElement>(null)
  const [hover, setHover] = useState<number | null>(null)

  // Aucune donnée (ex. tableau de bord d'un coach sans profil sportif) : pas de
  // bouton interactif — un <button> sans nom accessible échoue la règle axe
  // « button-name ». Espace réservé non interactif, comme DayBars/WeightArea.
  if (days.length === 0) return <div className={`h-12 ${className ?? ''}`} />

  const values = days.map((day) => day.duration_s)
  const maxCount = Math.max(0, ...values)
  const allEmpty = maxCount === 0
  const maxIndex = values.reduce((best, v, i, arr) => (v > arr[best] ? i : best), 0)

  const step = values.length > 1 ? AREA_WIDTH / (values.length - 1) : 0
  const points = values.map((v, i) => {
    const x = i * step
    const y = allEmpty
      ? AREA_HEIGHT - 2
      : AREA_HEIGHT - 2 - (v / (maxCount || 1)) * (AREA_HEIGHT - 6)
    return { x, y }
  })
  const linePath = `M${points.map((p) => `${p.x.toFixed(2)},${p.y.toFixed(2)}`).join(' L ')}`
  const areaPath = `${linePath} L ${((values.length - 1) * step).toFixed(2)},${AREA_HEIGHT} L 0,${AREA_HEIGHT} Z`

  const handleMove = (
    e: React.MouseEvent<HTMLButtonElement> | React.PointerEvent<HTMLButtonElement>,
  ) => {
    const rect = wrapperRef.current?.getBoundingClientRect()
    if (!rect || values.length === 0) return
    const x = ((e.clientX - rect.left) / rect.width) * AREA_WIDTH
    setHover(nearestPointIndex(points, x))
  }

  const clampPct = (index: number) =>
    Math.min(72, Math.max(28, (points[index].x / AREA_WIDTH) * 100))
  const hoveredDay = hover !== null ? days[hover] : null

  const summary = t('appDashboard.stats.areaSummary', {
    days: days.length,
    date: dateLabel(days[maxIndex].date, i18n.language),
    value: formatTotalSeconds(values[maxIndex], t),
  })

  return (
    <button
      type="button"
      ref={wrapperRef}
      aria-label={
        hoveredDay
          ? `${dateLabel(hoveredDay.date, i18n.language)} — ${formatTotalSeconds(hoveredDay.duration_s, t)}`
          : summary
      }
      onMouseMove={handleMove}
      onPointerDown={handleMove}
      onFocus={() => setHover(maxIndex)}
      onBlur={() => setHover(null)}
      onClick={handleMove}
      className={`relative block w-full cursor-crosshair rounded-md text-left focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring ${className ?? ''}`}
    >
      <svg
        aria-hidden="true"
        viewBox={`0 0 ${AREA_WIDTH} ${AREA_HEIGHT}`}
        preserveAspectRatio="none"
        className="h-14 w-full"
      >
        <defs>
          <linearGradient id={id} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor={accent} stopOpacity={0.4} />
            <stop offset="100%" stopColor={accent} stopOpacity={0.04} />
          </linearGradient>
        </defs>
        {!allEmpty && <path d={areaPath} fill={`url(#${id})`} />}
        {hover !== null && (
          <line
            x1={points[hover].x}
            x2={points[hover].x}
            y1={0}
            y2={AREA_HEIGHT}
            stroke={withAlpha(theme.mutedForeground, 0.55)}
            strokeWidth={1}
            vectorEffect="non-scaling-stroke"
          />
        )}
        <path
          d={linePath}
          fill="none"
          stroke={accent}
          strokeWidth={2}
          strokeLinecap="round"
          strokeLinejoin="round"
          vectorEffect="non-scaling-stroke"
          opacity={allEmpty ? 0.35 : 1}
        />
        {hover !== null && (
          <circle
            cx={points[hover].x}
            cy={points[hover].y}
            r={3.5}
            fill={withAlpha(theme.mutedForeground, 0.2)}
            stroke={accent}
            strokeWidth={2}
            vectorEffect="non-scaling-stroke"
          />
        )}
      </svg>
      {hoveredDay && (
        <span
          aria-hidden="true"
          className="pointer-events-none absolute -top-2 z-10 -translate-x-1/2 -translate-y-full whitespace-nowrap rounded-md border border-border bg-card px-2 py-1 leading-tight text-foreground shadow-sm"
          style={{ left: `${clampPct(hover ?? 0)}%` }}
        >
          <span className={`${CHIP_TEXT} font-medium`}>
            {dateLabel(hoveredDay.date, i18n.language)}
          </span>
          <span className={`${CHIP_TEXT} text-muted-foreground`}>
            {formatTotalSeconds(hoveredDay.duration_s, t)}
          </span>
        </span>
      )}
    </button>
  )
}

/** Anneau de progression (fraction 0..1) — ex. part de séances à examiner. */
export function RingProgress({
  fraction,
  accent,
  count,
  total,
  className,
}: {
  fraction: number
  /** Couleur de la progression (tokens résolus). */
  accent?: string
  /** Nombre de séances à examiner (pour l'info-bulle). */
  count: number
  /** Nombre total de séances de la fenêtre (pour l'info-bulle). */
  total: number
  className?: string
}) {
  const theme = useChartTheme()
  const { t } = useTranslation()
  const [hover, setHover] = useState(false)
  const radius = 17
  const circumference = 2 * Math.PI * radius
  const pct = Math.min(1, Math.max(0, fraction))
  const color = accent ?? theme.categorical[1] ?? '#fbbf24'
  const tooltipText = t('appDashboard.stats.ringTooltip', { count, total })

  return (
    <div className={`relative flex justify-center ${CHIP_BAND_CLASS} ${className ?? ''}`}>
      <button
        type="button"
        aria-label={tooltipText}
        onMouseEnter={() => setHover(true)}
        onMouseLeave={() => setHover(false)}
        onFocus={() => setHover(true)}
        onBlur={() => setHover(false)}
        className="rounded-full text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
      >
        <svg viewBox="0 0 48 48" className="size-14" aria-hidden="true">
          <circle
            cx="24"
            cy="24"
            r={radius}
            fill="none"
            stroke={withAlpha(theme.mutedForeground, 0.25)}
            strokeWidth={5}
          />
          {pct > 0 && (
            <circle
              cx="24"
              cy="24"
              r={radius}
              fill="none"
              style={{ stroke: color }}
              strokeWidth={5}
              strokeLinecap="round"
              strokeDasharray={`${circumference}`}
              strokeDashoffset={`${circumference * (1 - pct)}`}
              transform="rotate(-90 24 24)"
            />
          )}
        </svg>
      </button>
      {hover && (
        <span
          aria-hidden="true"
          className="pointer-events-none absolute top-0 left-1/2 z-10 -translate-x-1/2 whitespace-nowrap rounded-md border border-border bg-card px-2 py-1 leading-tight text-foreground shadow-sm"
        >
          <span className={CHIP_TEXT}>{tooltipText}</span>
        </span>
      )}
    </div>
  )
}

/** Barres horizontales compactées par groupe (top N, par ordre du backend). */
export function GroupBars({
  groups,
  maxValue,
  className,
}: {
  groups: readonly { name: string; value: number; session_count: number }[]
  /** Valeur de référence (toujours > 0 si maxValue fourni). */
  maxValue?: number
  className?: string
}) {
  const theme = useChartTheme()
  const { t, i18n } = useTranslation()
  const [hover, setHover] = useState<number | null>(null)
  const accent = theme.categorical[0] ?? '#a3e635'
  const max = maxValue ?? Math.max(0, ...groups.map((g) => g.value))

  const hoveredGroup = hover !== null ? groups[hover] : null

  return (
    <div className={`relative ${CHIP_BAND_CLASS} ${className ?? ''}`}>
      <div className="flex w-full flex-col gap-1.5">
        {groups.map((group, index) => (
          <button
            key={group.name}
            type="button"
            onMouseEnter={() => setHover(index)}
            onMouseLeave={() => setHover(null)}
            onFocus={() => setHover(index)}
            onBlur={() => setHover(null)}
            className="flex cursor-default items-center gap-2 rounded-sm focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
          >
            <span className="w-[4.5rem] shrink-0 truncate text-[10px] font-medium text-muted-foreground">
              {group.name}
            </span>
            <div className="h-2 min-w-0 flex-1 overflow-hidden rounded-full bg-muted/60">
              <div
                aria-hidden="true"
                className="h-full rounded-full"
                style={{
                  width: `${max > 0 ? Math.max(6, (group.value / max) * 100) : 0}%`,
                  backgroundColor: accent,
                }}
              />
            </div>
            <span className="w-14 shrink-0 text-right text-[10px] font-semibold tabular-nums text-foreground">
              {`${formatValue(group.value, i18n.language)} µV`}
            </span>
          </button>
        ))}
      </div>
      {hoveredGroup && (
        <ChartChip style={{ left: '50%' }}>
          <span className={`${CHIP_TEXT} font-medium`}>{hoveredGroup.name}</span>
          <span className={`${CHIP_TEXT} text-muted-foreground`}>
            {formatValue(hoveredGroup.value, i18n.language)} µV ·{' '}
            {t('appDashboard.dailyActivity.sessions', { count: hoveredGroup.session_count })}
          </span>
        </ChartChip>
      )}
    </div>
  )
}

/** Mini-graphique en aire (sparkline riche) — tendance µV d'une zone. */
export function MiniSparkline({
  points,
  className,
}: {
  points: readonly TrendPoint[]
  className?: string
}) {
  const theme = useChartTheme()
  const { t, i18n } = useTranslation()
  const id = useId()
  const accent = theme.categorical[0] ?? '#a3e635'
  const wrapperRef = useRef<HTMLButtonElement>(null)
  const [hover, setHover] = useState<number | null>(null)

  const max = Math.max(0, ...points.map((p) => p.value))
  const min = Math.min(0, ...points.map((p) => p.value))
  const span = max - min || 1
  const allEmpty = points.length < 2 || max === min
  const maxIndex = points.reduce((best, p, i, arr) => (p.value > arr[best].value ? i : best), 0)

  if (allEmpty) return <div className={`h-9 ${className ?? ''}`} />

  const step = points.length > 1 ? AREA_WIDTH / (points.length - 1) : 0
  const pts = points.map((p, i) => {
    const x = i * step
    const y = AREA_HEIGHT - 3 - ((p.value - min) / span) * (AREA_HEIGHT - 6)
    return { x, y, value: p.value, date: p.date }
  })
  const linePath = `M${pts.map((p) => `${p.x.toFixed(2)},${p.y.toFixed(2)}`).join(' L ')}`
  const areaPath = `${linePath} L ${((points.length - 1) * step).toFixed(2)},${AREA_HEIGHT} L 0,${AREA_HEIGHT} Z`

  const handleMove = (
    e: React.MouseEvent<HTMLButtonElement> | React.PointerEvent<HTMLButtonElement>,
  ) => {
    const rect = wrapperRef.current?.getBoundingClientRect()
    if (!rect || points.length === 0) return
    const x = ((e.clientX - rect.left) / rect.width) * AREA_WIDTH
    setHover(nearestPointIndex(pts, x))
  }

  const clampPct = (index: number) => Math.min(72, Math.max(28, (pts[index].x / AREA_WIDTH) * 100))
  const hoveredPoint = hover !== null ? pts[hover] : null

  const summary = t('appDashboard.stats.sparklineSummary', {
    points: points.length,
    date: dateLabel(points[maxIndex].date, i18n.language),
    value: formatValue(points[maxIndex].value, i18n.language),
  })

  return (
    <button
      type="button"
      ref={wrapperRef}
      aria-label={
        hoveredPoint
          ? `${dateLabel(hoveredPoint.date, i18n.language)} — ${formatValue(hoveredPoint.value, i18n.language)} µV`
          : summary
      }
      onMouseMove={handleMove}
      onPointerDown={handleMove}
      onFocus={() => setHover(maxIndex)}
      onBlur={() => setHover(null)}
      onClick={handleMove}
      className={`relative block w-full cursor-crosshair rounded-md text-left focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring ${className ?? ''}`}
    >
      <svg
        aria-hidden="true"
        viewBox={`0 0 ${AREA_WIDTH} ${AREA_HEIGHT}`}
        preserveAspectRatio="none"
        className="h-12 w-full"
      >
        <defs>
          <linearGradient id={id} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor={accent} stopOpacity={0.35} />
            <stop offset="100%" stopColor={accent} stopOpacity={0.03} />
          </linearGradient>
        </defs>
        {!allEmpty && <path d={areaPath} fill={`url(#${id})`} />}
        {hover !== null && (
          <line
            x1={pts[hover].x}
            x2={pts[hover].x}
            y1={0}
            y2={AREA_HEIGHT}
            stroke={withAlpha(theme.mutedForeground, 0.55)}
            strokeWidth={1}
            vectorEffect="non-scaling-stroke"
          />
        )}
        <path
          d={linePath}
          fill="none"
          stroke={accent}
          strokeWidth={2}
          strokeLinecap="round"
          strokeLinejoin="round"
          vectorEffect="non-scaling-stroke"
        />
        {hover !== null && (
          <circle
            cx={pts[hover].x}
            cy={pts[hover].y}
            r={3.5}
            fill={withAlpha(theme.mutedForeground, 0.2)}
            stroke={accent}
            strokeWidth={2}
            vectorEffect="non-scaling-stroke"
          />
        )}
      </svg>
      {hoveredPoint && (
        <span
          aria-hidden="true"
          className="pointer-events-none absolute -top-2 z-10 -translate-x-1/2 -translate-y-full whitespace-nowrap rounded-md border border-border bg-card px-2 py-1 leading-tight text-foreground shadow-sm"
          style={{ left: `${clampPct(hover ?? 0)}%` }}
        >
          <span className={`${CHIP_TEXT} font-medium`}>
            {dateLabel(hoveredPoint.date, i18n.language)}
          </span>
          <span className={`${CHIP_TEXT} text-muted-foreground`}>
            {formatValue(hoveredPoint.value, i18n.language)} µV
          </span>
        </span>
      )}
    </button>
  )
}

/** Un point de la série pondérale (`body-weight/progress/` → `points`). */
type WeightPointSeries = { date: string; weight_kg: number }

/**
 * Aire miniature de l'évolution du poids (suivi pondéral, F22) — points de
 * progression dans l'ordre chronologique (du plus ancien au plus récent).
 *
 * L'échelle Y est min-max (et non « depuis zéro ») : le poids vit dans une
 * bande étroite, une échelle absolue aplatirait la courbe. Une série plate
 * (ou un point seul) tracé en ligne médiane ; la chip affiche date + masse.
 */
export function WeightArea({
  points,
  className,
}: {
  points: readonly WeightPointSeries[]
  className?: string
}) {
  const theme = useChartTheme()
  const { t, i18n } = useTranslation()
  const id = useId()
  const accent = theme.categorical[0] ?? '#a3e635'
  const wrapperRef = useRef<HTMLButtonElement>(null)
  const [hover, setHover] = useState<number | null>(null)

  if (points.length === 0) return <div className={`h-12 ${className ?? ''}`} />

  const values = points.map((point) => point.weight_kg)
  const min = Math.min(...values)
  const max = Math.max(...values)
  const span = max - min
  // Série plate : ligne médiane (une échelle min-max dégénérerait en 0/0).
  const yFor = (value: number) =>
    span > 0 ? AREA_HEIGHT - 3 - ((value - min) / span) * (AREA_HEIGHT - 6) : AREA_HEIGHT / 2

  const step = points.length > 1 ? AREA_WIDTH / (points.length - 1) : 0
  const pts = points.map((point, index) => ({
    x: points.length > 1 ? index * step : AREA_WIDTH / 2,
    y: yFor(point.weight_kg),
    date: point.date,
    value: point.weight_kg,
  }))
  // Point seul : ligne horizontale pleine largeur (pas de segment dégénéré).
  const linePath =
    pts.length === 1
      ? `M0,${pts[0].y.toFixed(2)} L ${AREA_WIDTH},${pts[0].y.toFixed(2)}`
      : `M${pts.map((p) => `${p.x.toFixed(2)},${p.y.toFixed(2)}`).join(' L ')}`
  // Fermeture de l'aire : le dernier point est toujours à AREA_WIDTH (pas de
  // segment dégénéré ni d'arête diagonale pour la pesée unique).
  const areaPath = `${linePath} L ${AREA_WIDTH},${AREA_HEIGHT} L 0,${AREA_HEIGHT} Z`

  const handleMove = (
    e: React.MouseEvent<HTMLButtonElement> | React.PointerEvent<HTMLButtonElement>,
  ) => {
    const rect = wrapperRef.current?.getBoundingClientRect()
    if (!rect || pts.length === 0) return
    const x = ((e.clientX - rect.left) / rect.width) * AREA_WIDTH
    setHover(nearestPointIndex(pts, x))
  }

  const clampPct = (index: number) => Math.min(72, Math.max(28, (pts[index].x / AREA_WIDTH) * 100))
  const hoveredPoint = hover !== null ? pts[hover] : null
  // Dernière pesée (série chronologique) : résumé accessible sans survol.
  const last = points[points.length - 1]
  const summary = t('appDashboard.stats.weightSummary', {
    count: points.length,
    value: formatValue(last.weight_kg, i18n.language),
    date: dateLabel(last.date, i18n.language),
  })

  return (
    <button
      type="button"
      ref={wrapperRef}
      aria-label={
        hoveredPoint
          ? `${dateLabel(hoveredPoint.date, i18n.language)} — ${formatValue(hoveredPoint.value, i18n.language)} kg`
          : summary
      }
      onMouseMove={handleMove}
      onPointerDown={handleMove}
      onFocus={() => setHover(points.length - 1)}
      onBlur={() => setHover(null)}
      onClick={handleMove}
      className={`relative block w-full cursor-crosshair rounded-md text-left focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring ${className ?? ''}`}
    >
      <svg
        aria-hidden="true"
        viewBox={`0 0 ${AREA_WIDTH} ${AREA_HEIGHT}`}
        preserveAspectRatio="none"
        className="h-12 w-full"
      >
        <defs>
          <linearGradient id={id} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor={accent} stopOpacity={0.4} />
            <stop offset="100%" stopColor={accent} stopOpacity={0.04} />
          </linearGradient>
        </defs>
        <path d={areaPath} fill={`url(#${id})`} />
        {hover !== null && (
          <line
            x1={pts[hover].x}
            x2={pts[hover].x}
            y1={0}
            y2={AREA_HEIGHT}
            stroke={withAlpha(theme.mutedForeground, 0.55)}
            strokeWidth={1}
            vectorEffect="non-scaling-stroke"
          />
        )}
        <path
          d={linePath}
          fill="none"
          stroke={accent}
          strokeWidth={2}
          strokeLinecap="round"
          strokeLinejoin="round"
          vectorEffect="non-scaling-stroke"
        />
        {hover !== null && (
          <circle
            cx={pts[hover].x}
            cy={pts[hover].y}
            r={3.5}
            fill={withAlpha(theme.mutedForeground, 0.2)}
            stroke={accent}
            strokeWidth={2}
            vectorEffect="non-scaling-stroke"
          />
        )}
      </svg>
      {hoveredPoint && (
        <span
          aria-hidden="true"
          className="pointer-events-none absolute -top-2 z-10 -translate-x-1/2 -translate-y-full whitespace-nowrap rounded-md border border-border bg-card px-2 py-1 leading-tight text-foreground shadow-sm"
          style={{ left: `${clampPct(hover ?? 0)}%` }}
        >
          <span className={`${CHIP_TEXT} font-medium`}>
            {dateLabel(hoveredPoint.date, i18n.language)}
          </span>
          <span className={`${CHIP_TEXT} text-muted-foreground`}>
            {formatValue(hoveredPoint.value, i18n.language)} kg
          </span>
        </span>
      )}
    </button>
  )
}

/** Heure locale (ex. « 19:37 ») ; null si la valeur est illisible. */
function formatTime(iso: string | null, locale: string): string | null {
  if (!iso) return null
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return null
  return new Intl.DateTimeFormat(locale, { timeStyle: 'short' }).format(date)
}

/**
 * Barre de durée de la dernière séance : l'échelle est la meilleure journée
 * de la fenêtre (données réelles, aucune référence inventée). Notée au repos
 * (libellé + durée) et fournie entièrement au survol/à la tabulation (plage
 * horaire, nombre d'avertissements) — la chip est aria-hidden, le nom accessible
 * vient du contenu visible.
 */
export function SessionDuration({
  seconds,
  startAt,
  endAt,
  maxSeconds,
  warningsCount = 0,
  className,
}: {
  seconds: number | null
  startAt: string | null
  endAt: string | null
  maxSeconds?: number
  warningsCount?: number
  className?: string
}) {
  const theme = useChartTheme()
  const { t, i18n } = useTranslation()
  const [hover, setHover] = useState(false)
  const accent = theme.categorical[0] ?? '#a3e635'

  const startTime = formatTime(startAt, i18n.language)
  const endTime = formatTime(endAt, i18n.language)
  const hasData = seconds !== null || startTime !== null || endTime !== null

  const durationText =
    seconds === null
      ? t('appDashboard.stats.durationUnknown')
      : seconds < 60
        ? t('sessions.duration.seconds', { s: seconds })
        : formatTotalSeconds(seconds, t)
  const times = [startTime, endTime].filter(Boolean).join(' → ')
  const warningsText =
    warningsCount > 0 ? t('appDashboard.attention.warningsCount', { count: warningsCount }) : null
  const details = [times, warningsText].filter(Boolean).join(' · ')

  if (!hasData) {
    return (
      <div className={`relative ${CHIP_BAND_CLASS} ${className ?? ''}`}>
        <div className="flex items-baseline justify-between gap-2">
          <span className="text-[10px] font-medium tracking-[0.08em] text-muted-foreground uppercase">
            {t('appDashboard.stats.durationLabel')}
          </span>
          <span className="text-[11px] font-semibold text-muted-foreground tabular-nums">—</span>
        </div>
        <div className="mt-1.5 h-2 w-full rounded-full bg-muted/60" aria-hidden="true" />
      </div>
    )
  }

  const max = maxSeconds && maxSeconds > 0 ? maxSeconds : 0
  const fillPct =
    seconds !== null && seconds > 0 && max > 0 ? Math.min(100, (seconds / max) * 100) : 0

  return (
    <button
      type="button"
      onMouseEnter={() => setHover(true)}
      onMouseLeave={() => setHover(false)}
      onFocus={() => setHover(true)}
      onBlur={() => setHover(false)}
      className={`relative block w-full cursor-default rounded-md text-left focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring ${CHIP_BAND_CLASS} ${className ?? ''}`}
    >
      <span className="flex items-baseline justify-between gap-2">
        <span className="text-[10px] font-medium tracking-[0.08em] text-muted-foreground uppercase">
          {t('appDashboard.stats.durationLabel')}
        </span>
        <span className="text-[11px] font-semibold text-foreground tabular-nums">
          {durationText}
        </span>
      </span>
      <span className="mt-1.5 block h-2 w-full overflow-hidden rounded-full bg-muted/60">
        {fillPct > 0 && (
          <span
            aria-hidden="true"
            className="block h-full rounded-full"
            style={{ width: `${fillPct}%`, backgroundColor: accent }}
          />
        )}
      </span>
      <span className="sr-only">{details}</span>
      {hover && (
        <ChartChip style={{ left: '50%' }}>
          <span className={`${CHIP_TEXT} font-medium`}>{durationText}</span>
          {details ? <span className={`${CHIP_TEXT} text-muted-foreground`}>{details}</span> : null}
        </ChartChip>
      )}
    </button>
  )
}
