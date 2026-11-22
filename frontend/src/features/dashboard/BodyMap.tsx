/**
 * F13 — Schéma anatomique du tableau de bord (style Apple Santé).
 *
 * Une seule SVG à deux silhouettes frontales (face avant + face arrière) :
 * les zones ciblées sont colorées en séquentiel selon l'activité du groupe
 * sur 30 jours (`groups`, bloc `muscles.groups[]` de la synthèse), la zone
 * active est soulignée. Les couleurs passent par le thème de graphiques
 * (tokens résolus) — aucune couleur en dur. Phase 1 : composant purement
 * présentatif, `onZoneSelect` sera branché en phase 2.
 */

import { useState } from 'react'
import type * as React from 'react'
import { useTranslation } from 'react-i18next'

import { Skeleton } from '@/components/ui/skeleton'
import { useChartTheme, withAlpha } from '@/lib/chart-theme'
import { cn } from '@/lib/utils'

import type { DashboardMuscleGroup } from './types'

interface BodyMapProps extends React.ComponentProps<'div'> {
  groups: DashboardMuscleGroup[]
  /** Code du groupe mis en évidence (zone ciblée). */
  activeGroupCode?: string | null
  loading?: boolean
  /** Optionnel (utilisé en phase 2) : sélection de zone au clic/clavier. */
  onZoneSelect?: (code: string) => void
}

type Side = 'left' | 'right'

/** Forme du viewBox 460×520 : cercle ou rectangle arrondi. */
interface ShapeDef {
  kind: 'circle' | 'rect'
  cx?: number
  cy?: number
  r?: number
  x?: number
  y?: number
  width?: number
  height?: number
  rx?: number
  /** Code du groupe musculaire (zone) ; absent = forme neutre du squelette. */
  zone?: string
  side?: Side
}

/** Décale une forme de la silhouette avant vers la silhouette arrière. */
const BACK_SHIFT_X = 230
function toBack(shape: ShapeDef): ShapeDef {
  return shape.cx !== undefined
    ? { ...shape, cx: shape.cx + BACK_SHIFT_X }
    : { ...shape, x: (shape.x ?? 0) + BACK_SHIFT_X }
}

/* ——— Géométrie de base (capsules arrondies régulières) ——— */

/** Squelette neutre de la silhouette avant (tête, cou, bassin, mains, pieds). */
const FRONT_NEUTRALS: readonly ShapeDef[] = [
  { kind: 'circle', cx: 115, cy: 40, r: 26 },
  { kind: 'rect', x: 103, y: 64, width: 24, height: 16, rx: 8 },
  { kind: 'rect', x: 74, y: 224, width: 82, height: 16, rx: 8 },
  { kind: 'circle', cx: 57, cy: 258, r: 9 },
  { kind: 'circle', cx: 173, cy: 258, r: 9 },
  { kind: 'rect', x: 76, y: 438, width: 36, height: 14, rx: 7 },
  { kind: 'rect', x: 108, y: 438, width: 36, height: 14, rx: 7 },
]

/** Squelette neutre de la silhouette arrière (même squelette, décalé de +230). */
const BACK_NEUTRALS: readonly ShapeDef[] = FRONT_NEUTRALS.map(toBack)

/** Zones de la silhouette avant (torse + membres ; le mollet est à l'arrière). */
const FRONT_ZONES: readonly ShapeDef[] = [
  { kind: 'rect', zone: 'chest', x: 70, y: 80, width: 90, height: 76, rx: 26 },
  { kind: 'rect', zone: 'abdomen', x: 74, y: 160, width: 82, height: 60, rx: 22 },
  { kind: 'circle', zone: 'shoulder', side: 'left', cx: 56, cy: 96, r: 16 },
  { kind: 'circle', zone: 'shoulder', side: 'right', cx: 174, cy: 96, r: 16 },
  { kind: 'rect', zone: 'upper_arm', side: 'left', x: 42, y: 110, width: 28, height: 68, rx: 14 },
  { kind: 'rect', zone: 'upper_arm', side: 'right', x: 160, y: 110, width: 28, height: 68, rx: 14 },
  { kind: 'rect', zone: 'forearm', side: 'left', x: 45, y: 184, width: 23, height: 62, rx: 11.5 },
  { kind: 'rect', zone: 'forearm', side: 'right', x: 162, y: 184, width: 23, height: 62, rx: 11.5 },
  { kind: 'rect', zone: 'thigh', side: 'left', x: 79, y: 246, width: 32, height: 92, rx: 15 },
  { kind: 'rect', zone: 'thigh', side: 'right', x: 109, y: 246, width: 32, height: 92, rx: 15 },
  { kind: 'rect', zone: 'shin', side: 'left', x: 81, y: 344, width: 28, height: 90, rx: 13 },
  { kind: 'rect', zone: 'shin', side: 'right', x: 111, y: 344, width: 28, height: 90, rx: 13 },
]

/** Zones de la silhouette arrière : dos + fessiers, membres décalés de +230. */
const BACK_ZONES: readonly ShapeDef[] = [
  { kind: 'rect', zone: 'back', x: 300, y: 80, width: 90, height: 128, rx: 26 },
  { kind: 'rect', zone: 'glutes', x: 304, y: 212, width: 82, height: 48, rx: 20 },
  ...FRONT_ZONES.filter(
    (s) =>
      s.zone === 'shoulder' || s.zone === 'upper_arm' || s.zone === 'forearm' || s.zone === 'thigh',
  ).map(toBack),
  { kind: 'rect', zone: 'calf', side: 'left', x: 311, y: 344, width: 28, height: 90, rx: 13 },
  { kind: 'rect', zone: 'calf', side: 'right', x: 341, y: 344, width: 28, height: 90, rx: 13 },
]

/** Regroupe les formes par code de zone (ordre = ordre d'apparition). */
function groupShapes(shapes: readonly ShapeDef[]): Array<{ code: string; shapes: ShapeDef[] }> {
  const order: string[] = []
  const byCode = new Map<string, ShapeDef[]>()
  for (const shape of shapes) {
    if (!shape.zone) continue
    const list = byCode.get(shape.zone)
    if (list) list.push(shape)
    else {
      byCode.set(shape.zone, [shape])
      order.push(shape.zone)
    }
  }
  return order.map((code) => ({ code, shapes: byCode.get(code)! }))
}

const ZONE_GROUPS = groupShapes([...FRONT_ZONES, ...BACK_ZONES])

function formatValue(value: number, language: string): string {
  return new Intl.NumberFormat(language, { maximumFractionDigits: 1 }).format(value)
}

/** Schéma anatomique : deux silhouettes, zones colorées par activité. */
export function BodyMap({
  groups,
  activeGroupCode = null,
  loading = false,
  onZoneSelect,
  className,
  ...props
}: BodyMapProps) {
  const { t, i18n } = useTranslation()
  const theme = useChartTheme()
  const [focusedZone, setFocusedZone] = useState<string | null>(null)

  if (loading) {
    return (
      <div className={cn('flex flex-col gap-3', className)} {...props}>
        <Skeleton className="aspect-[1/1.15] w-full" />
      </div>
    )
  }

  const groupByCode = new Map(groups.map((group) => [group.code, group]))
  const maxValue = Math.max(0, ...groups.map((group) => group.value))
  const interactive = onZoneSelect !== undefined

  /** Couleurs d'une zone : séquentiel par ratio, neutre sans donnée. */
  function zoneStyle(code: string) {
    const emphasized = code === activeGroupCode || focusedZone === code
    const stroke = emphasized ? theme.categorical[0] : theme.border
    const strokeWidth = emphasized ? 2.5 : 1
    const group = groupByCode.get(code)
    if (!group || maxValue <= 0) {
      return { fill: withAlpha(theme.mutedForeground, 0.12), stroke, strokeWidth }
    }
    const ratio = Math.min(1, Math.max(0, group.value / maxValue))
    const color = theme.sequential[Math.min(4, Math.floor(ratio * 5))]
    // La zone active est pleine opacité ; les autres vont de 30 % à 100 %.
    const alpha = code === activeGroupCode ? 1 : 0.3 + 0.7 * ratio
    return { fill: withAlpha(color, alpha), stroke, strokeWidth }
  }

  /** Info-bulle native : libellé backend + valeur formatée (aucun des deux sans donnée). */
  function zoneTitle(code: string): string | null {
    const group = groupByCode.get(code)
    if (!group) return null
    return `${group.name} — ${formatValue(group.value, i18n.language)} µV`
  }

  function renderShape(shape: ShapeDef, index: number) {
    // Forme neutre : code vide → style du squelette, pas d'attributs de zone.
    const code = shape.zone ?? ''
    const style = zoneStyle(code)
    const title = zoneTitle(code)
    const dataAttributes: Record<string, string> = {}
    if (shape.zone) {
      dataAttributes['data-zone'] = shape.zone
      if (shape.side) dataAttributes['data-side'] = shape.side
      if (shape.zone === activeGroupCode) dataAttributes['data-active'] = 'true'
    }
    const child = title ? <title>{title}</title> : null
    return shape.kind === 'circle' ? (
      <circle
        key={index}
        {...dataAttributes}
        cx={shape.cx}
        cy={shape.cy}
        r={shape.r}
        fill={style.fill}
        stroke={style.stroke}
        strokeWidth={style.strokeWidth}
      >
        {child}
      </circle>
    ) : (
      <rect
        key={index}
        {...dataAttributes}
        x={shape.x}
        y={shape.y}
        width={shape.width}
        height={shape.height}
        rx={shape.rx}
        fill={style.fill}
        stroke={style.stroke}
        strokeWidth={style.strokeWidth}
      >
        {child}
      </rect>
    )
  }

  return (
    <div className={cn('flex flex-col gap-3', className)} {...props}>
      <svg
        viewBox="0 0 460 520"
        role="img"
        aria-label={t('appDashboard.bodyMap.description')}
        className="h-auto w-full"
      >
        {FRONT_NEUTRALS.map((shape, index) => renderShape({ ...shape }, index))}
        {BACK_NEUTRALS.map((shape, index) =>
          renderShape({ ...shape }, index + FRONT_NEUTRALS.length),
        )}
        {ZONE_GROUPS.map((zone) => {
          const isActive = zone.code === activeGroupCode
          return (
            <g
              key={zone.code}
              role={interactive ? 'button' : undefined}
              tabIndex={interactive ? 0 : undefined}
              aria-label={interactive ? (groupByCode.get(zone.code)?.name ?? zone.code) : undefined}
              aria-pressed={interactive ? (isActive ? 'true' : 'false') : undefined}
              className={cn(interactive && 'cursor-pointer')}
              onClick={interactive ? () => onZoneSelect?.(zone.code) : undefined}
              onKeyDown={
                interactive
                  ? (event) => {
                      if (event.key === 'Enter' || event.key === ' ') {
                        event.preventDefault()
                        onZoneSelect?.(zone.code)
                      }
                    }
                  : undefined
              }
              onFocus={interactive ? () => setFocusedZone(zone.code) : undefined}
              onBlur={interactive ? () => setFocusedZone(null) : undefined}
            >
              {zone.shapes.map((shape, index) => renderShape(shape, index))}
            </g>
          )
        })}
        <text x={115} y={492} textAnchor="middle" fontSize={13} fill={theme.mutedForeground}>
          {t('appDashboard.bodyMap.front')}
        </text>
        <text x={345} y={492} textAnchor="middle" fontSize={13} fill={theme.mutedForeground}>
          {t('appDashboard.bodyMap.back')}
        </text>
      </svg>
      <div className="flex items-center gap-3 text-xs text-muted-foreground">
        <span>{t('appDashboard.bodyMap.legendLow')}</span>
        <div
          aria-hidden="true"
          className="h-2 flex-1 rounded-full"
          style={{
            background: `linear-gradient(90deg, ${withAlpha(theme.sequential[0], 0.3)}, ${theme.sequential[4]})`,
          }}
        />
        <span>{t('appDashboard.bodyMap.legendHigh')}</span>
      </div>
      {groups.length === 0 ? (
        <p className="text-center text-sm text-muted-foreground">
          {t('appDashboard.bodyMap.noData')}
        </p>
      ) : null}
    </div>
  )
}

export type { BodyMapProps }
