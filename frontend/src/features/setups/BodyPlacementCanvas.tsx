/**
 * F09 (extension « placement visuel ») — Schéma anatomique cliquable pour poser
 * les capteurs : wrapper de `react-muscle-highlighter` (même librairie que le
 * dashboard) avec une couche de marqueurs superposés.
 *
 * Interactions :
 * - clic sur un path → mapping zone (`visual-placement-mapping`) + point du
 *   clic en ratios 0..1 + tiercelle verticale (via `getBBox`, navigateur uniquement) ;
 * - clic sur un marqueur → sélection du capteur correspondant ;
 * - repli clavier (`<details>`) : un bouton par zone plaçable de la vue, avec
 *   position prise au centroïde de la zone (chemins SVG mesurés au montage).
 *
 * Le listener de clic est natif (pas de `onClick` JSX sur la `div`) : la règle
 * jsx-a11y `click-events-have-key-events` s'applique aux éléments statiques ;
 * ici la silhouette est décorative (`aria-hidden`, comme le dashboard) et le
 * chemin clavier est le repli ci-dessous + la liste des capteurs.
 */

import { useEffect, useRef, useState } from 'react'
import type * as React from 'react'
import Body, { type ExtendedBodyPart, type Slug } from 'react-muscle-highlighter'
import { useTranslation } from 'react-i18next'

import { Button } from '@/components/ui/button'
import { useChartTheme, withAlpha } from '@/lib/chart-theme'
import { cn } from '@/lib/utils'

import {
  NON_PLACEABLE_SLUGS,
  PLACEMENT_ZONES,
  positionPart,
  screenSideForAthleteSide,
  zoneFor,
  zonesForView,
  type PlacementPoint,
  type PlacementView,
  type PlacementZone,
} from './visual-placement-mapping'

/** Point en ratios 0..1 (cadre SVG rendu). */
interface Point {
  x: number
  y: number
}

/** Centroïdes d'une zone, par côté écran (`null` si le DOM ne mesure rien). */
export type ZoneCentroids = Record<
  string,
  { left: Point | null; right: Point | null; common: Point | null }
>

/** Marqueur à afficher (un capteur posé, dans la vue courante). */
export interface PlacedMarker {
  key: string
  slug: string
  view: PlacementView
  x: number
  y: number
  muscleName: string
}

export interface BodyPlacementCanvasProps extends React.ComponentProps<'div'> {
  view: PlacementView
  gender: 'male' | 'female'
  markers: PlacedMarker[]
  selectedKey: string | null
  /** Clic sur une zone plaçable → ajout d'un capteur au point donné. */
  onZonePress: (zone: PlacementZone, point: PlacementPoint) => void
  /** Sélection d'un marqueur existant. */
  onMarkerSelect: (key: string) => void
  /** Clic sur une zone sans muscle plaçable (tête, genoux…). */
  onNotPlaceable: () => void
  /** Repli clavier : ajout d'un capteur au centroïde de la zone (ou `null`). */
  onKeyboardAdd: (zone: PlacementZone, centroid: Point | null) => void
  /** Remonte les centroïdes mesurés (repositionnement au changement de côté). */
  onCentroidsChange?: (centroids: ZoneCentroids) => void
  /** Libellé d'un muscle du catalogue à partir de son code. */
  muscleNameFor: (code: string) => string
}

/** ViewBox de chaque vue de la librairie (mesures `getBBox` en unités utilisateur). */
const VIEW_BOXES: Record<PlacementView, { x: number; y: number; w: number; h: number }> = {
  front: { x: 0, y: 0, w: 724, h: 1448 },
  back: { x: 724, y: 0, w: 724, h: 1448 },
}

/**
 * Tous les slugs rendus par la librairie (zones plaçables des deux vues + zones
 * non plaçables). Une entrée `data` PAR slug est indispensable : sans elle, la
 * librairie conserve le remplissage « anatomique » foncé cusiné dans ses assets
 * au lieu du `defaultFill` clair (le merge n'écrase `styles` que si l'entrée
 * existe). Les slugs absents d'une vue/gendre sont simplement ignorés.
 */
const ALL_SLOTS: readonly Slug[] = [
  ...new Set<Slug>([...PLACEMENT_ZONES.map((zone) => zone.slug), ...NON_PLACEABLE_SLUGS]),
]

function clamp01(value: number): number {
  return Math.min(1, Math.max(0, value))
}

/** `getBBox` sans dépendance au navigateur (absent en jsdom). */
function bboxOf(path: Element): DOMRect | null {
  const candidate = path as unknown as { getBBox?: () => DOMRect }
  if (typeof candidate.getBBox !== 'function') return null
  try {
    return candidate.getBBox()
  } catch {
    return null
  }
}

/** Schéma anatomique cliquable + marqueurs de capteurs + repli clavier. */
export function BodyPlacementCanvas({
  view,
  gender,
  markers,
  selectedKey,
  onZonePress,
  onMarkerSelect,
  onNotPlaceable,
  onKeyboardAdd,
  onCentroidsChange,
  muscleNameFor,
  className,
  ...props
}: BodyPlacementCanvasProps) {
  const { t } = useTranslation()
  const theme = useChartTheme()
  const containerRef = useRef<HTMLDivElement>(null)
  const [centroids, setCentroids] = useState<ZoneCentroids>({})

  // Callbacks stables pour le listener natif (pas de re-attachement à chaque rendu).
  const callbacksRef = useRef({ onZonePress, onNotPlaceable })
  callbacksRef.current = { onZonePress, onNotPlaceable }

  // Clic natif sur le conteneur : le `path` cliqué porte son slug en `id`
  // (library) ; le point est converti en ratios du cadre rendu.
  useEffect(() => {
    const element = containerRef.current
    if (element === null) return

    const handleClick = (event: Event) => {
      const mouse = event as MouseEvent
      const target = mouse.target
      if (!(target instanceof Element)) return
      const path = target.closest('path')
      const slug = path?.id ?? ''
      if (slug === '') return

      const zone = zoneFor(view, slug)
      const rect = element.getBoundingClientRect()
      const x = rect.width > 0 ? clamp01((mouse.clientX - rect.left) / rect.width) : 0.5
      const y = rect.height > 0 ? clamp01((mouse.clientY - rect.top) / rect.height) : 0.5
      if (zone === null) {
        if (NON_PLACEABLE_SLUGS.includes(slug as (typeof NON_PLACEABLE_SLUGS)[number])) {
          callbacksRef.current.onNotPlaceable()
        }
        return
      }

      // Tiercelle verticale : position du clic dans le `bbox` du path cliqué.
      let part = positionPart(y)
      const bbox = path === null ? null : bboxOf(path)
      if (bbox !== null && bbox.height > 0) {
        const viewBox = VIEW_BOXES[view]
        const yUser = viewBox.y + y * viewBox.h
        part = positionPart((yUser - bbox.y) / bbox.height)
      }
      callbacksRef.current.onZonePress(zone, { x, y, part })
    }

    element.addEventListener('click', handleClick)
    return () => element.removeEventListener('click', handleClick)
  }, [view])

  // Centroïdes des zones (repli clavier + repositionnement au changement de
  // côté). Mesure DOM navigateur uniquement ; jsdom → centroïdes vides.
  useEffect(() => {
    const element = containerRef.current
    if (element === null) return
    if (element.querySelector('svg') === null) return

    const viewBox = VIEW_BOXES[view]
    const next: ZoneCentroids = {}
    for (const zone of zonesForView(view)) {
      const paths = element.querySelectorAll(`path[id="${zone.slug}"]`)
      const entry = {
        left: null as Point | null,
        right: null as Point | null,
        common: null as Point | null,
      }
      paths.forEach((path) => {
        const bbox = bboxOf(path)
        if (bbox === null || bbox.width <= 0 || bbox.height <= 0) return
        const point: Point = {
          x: clamp01((bbox.x + bbox.width / 2 - viewBox.x) / viewBox.w),
          y: clamp01((bbox.y + bbox.height / 2 - viewBox.y) / viewBox.h),
        }
        if (point.x < 0.5) entry.left = entry.left ?? point
        else entry.right = entry.right ?? point
      })
      next[zone.slug] = entry
    }
    setCentroids(next)
    onCentroidsChange?.(next)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [view, gender])

  /** Centroïde du côté ATHLÈTE donné (le nommage librairie est écran-relatif). */
  function centroidForAthleteSide(slug: string, side: 'left' | 'right'): Point | null {
    const entry = centroids[slug]
    if (entry === undefined) return null
    return entry[screenSideForAthleteSide(view, side)] ?? entry.common
  }

  // Une entrée par slug (voir `ALL_SLOTS`) : sans elle la librairie conserve le
  // remplissage foncé de ses assets. La zone du capteur sélectionné est accentuée,
  // comme le dashboard.
  const selectedMarker = markers.find((marker) => marker.key === selectedKey)
  const data: ExtendedBodyPart[] = ALL_SLOTS.map((slug) =>
    selectedMarker !== undefined && selectedMarker.slug === slug
      ? {
          styles: {
            fill: theme.categorical[0],
            stroke: theme.categorical[0],
            strokeWidth: 2.5,
          },
          slug,
        }
      : { slug },
  )

  return (
    <div className={cn('flex flex-col gap-4', className)} {...props}>
      <div ref={containerRef} className="relative mx-auto w-full max-w-[320px]">
        {/* La librairie fixe width/height en attributs ; le CSS les remplace pour
            suivre la colonne (ratio 1:2 du viewBox, centré). `aria-hidden` : la
            silhouette est décorative, le repli clavier ci-dessous et la liste des
            capteurs sont le chemin d'accès clavier. */}
        <div aria-hidden="true" className="[&_svg]:h-auto [&_svg]:w-full">
          <Body
            data={data}
            side={view}
            gender={gender}
            border={theme.border}
            defaultFill={withAlpha(theme.mutedForeground, 0.12)}
            disabledParts={[...NON_PLACEABLE_SLUGS]}
          />
        </div>

        {/* Marqueurs des capteurs posés (cette vue uniquement). */}
        <div className="pointer-events-none absolute inset-0">
          {markers.map((marker, index) => {
            const selected = marker.key === selectedKey
            return (
              <button
                key={marker.key}
                type="button"
                aria-pressed={selected}
                aria-label={t('setups.visual.markerLabel', {
                  number: index + 1,
                  muscle: marker.muscleName,
                })}
                onClick={(event) => {
                  event.stopPropagation()
                  onMarkerSelect(marker.key)
                }}
                className={cn(
                  'pointer-events-auto absolute flex -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full border-2 shadow-sm transition-transform duration-(--duration-fast)',
                  'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring',
                  selected
                    ? 'size-5 border-primary bg-primary/25'
                    : 'size-4 border-primary/70 bg-background/90 hover:scale-110',
                )}
                style={{ left: `${marker.x * 100}%`, top: `${marker.y * 100}%` }}
              >
                <span
                  aria-hidden="true"
                  className={cn(
                    'rounded-full',
                    selected ? 'size-2 bg-primary' : 'size-1.5 bg-primary/70',
                  )}
                />
              </button>
            )
          })}
        </div>
      </div>

      {/* Repli clavier : les paths de la librairie ne sont pas focusables. */}
      <details className="mx-auto w-full max-w-[420px]">
        <summary className="cursor-pointer text-sm font-medium text-muted-foreground hover:text-foreground">
          {t('setups.visual.keyboardTitle')}
        </summary>
        <div className="mt-2 flex flex-wrap justify-center gap-2">
          {zonesForView(view).map((zone) => (
            <Button
              key={`${zone.view}-${zone.slug}`}
              type="button"
              variant="secondary"
              size="sm"
              onClick={() => {
                const centroid = centroidForAthleteSide(zone.slug, 'left')
                onKeyboardAdd(zone, centroid)
              }}
            >
              {muscleNameFor(zone.defaultMuscleCode)}
            </Button>
          ))}
        </div>
      </details>
    </div>
  )
}
