/**
 * F09 (extension « placement visuel ») — Schéma anatomique cliquable pour poser
 * les capteurs : wrapper de `react-muscle-highlighter` (même librairie que le
 * dashboard) avec une couche de marqueurs superposés.
 *
 * Interactions :
 * - clic sur un path → mapping zone (`visual-placement-mapping`) + point du
 *   clic en ratios 0..1 + tiercelle verticale (via `getBBox`, navigateur uniquement) ;
 * - clic sur un marqueur → sélection du capteur correspondant ;
 * - GLISSER un marqueur → le capteur se déplace où on veut : au drop, le point
 *   est re-hit-testé (`elementsFromPoint`) — si la zone sous le marqueur change,
 *   le muscle suit (défaut de la nouvelle zone) ; un drop hors zone plaçable
 *   met à jour la position sans toucher au muscle ;
 * - marqueur focalisé + flèches → déplacement au clavier (maj = pas plus large) ;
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
  /**
   * Déplacement d'un marqueur déjà posé (glisser-déposer au pointeur, ou
   * flèches du clavier). `zone` est la zone plaçable résolue sous le nouveau
   * point (`null` si le point tombe hors zone plaçable — la position est alors
   * mise à jour sans changer le muscle). `point` porte le tiercelle recalculée.
   */
  onMarkerMove: (key: string, point: PlacementPoint, zone: PlacementZone | null) => void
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
export const ALL_SLOTS: readonly Slug[] = [
  ...new Set<Slug>([...PLACEMENT_ZONES.map((zone) => zone.slug), ...NON_PLACEABLE_SLUGS]),
]

function clamp01(value: number): number {
  return Math.min(1, Math.max(0, value))
}

/** Seuil (px) au-delà duquel un appui sur un marqueur devient un glisser. */
const DRAG_THRESHOLD_PX = 4
/** Pas de déplacement clavier d'un marqueur (ratio 0..1 ; maj = pas large). */
const KEYBOARD_MOVE_STEP = 0.02
const KEYBOARD_MOVE_STEP_LARGE = 0.05

/** Arrondi des positions (4 décimales = 0,01 % du cadre) : évite la dérive
 *  flottante des pas clavier cumulés (0.5 + 0.05 ≠ 0.55 en binaire). */
function round4(value: number): number {
  return Math.round(value * 10000) / 10000
}

/** Position en pourcentage du cadre, arrondie (stable dans le DOM : les
 *  multiplications par 100 réintroduiraient des artefacts flottants). */
function pct(value: number): string {
  return `${round4(value * 100)}%`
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
  onMarkerMove,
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

  // État du glisser-déposer d'un marqueur : `null` hors drag. Un seuil de
  // 4 px distingue un vrai déplacement d'un clic simple ; `dragMovedRef`
  // empêche le `click` suivant (sélection / ajout de capteur) de se
  // comporter en clic.
  const [drag, setDrag] = useState<{ key: string; x: number; y: number } | null>(null)
  const dragRef = useRef<{
    key: string
    pointerId: number
    startX: number
    startY: number
    moved: boolean
  } | null>(null)
  const dragMovedRef = useRef(false)

  // Callbacks stables pour le listener natif (pas de re-attachement à chaque rendu).
  const callbacksRef = useRef({ onZonePress, onNotPlaceable, view })
  callbacksRef.current = { onZonePress, onNotPlaceable, view }

  /**
   * Résout le path SVG sous un point écran (le marqueur en drag est filtré :
   * on ne retient que les `path` à `id` connu). `null` si rien de mesurable
   * (jsdom, point hors silhouette).
   */
  const pathAtScreenPoint = (clientX: number, clientY: number): Element | null => {
    if (typeof document.elementsFromPoint !== 'function') return null
    let elements: Element[]
    try {
      elements = document.elementsFromPoint(clientX, clientY)
    } catch {
      return null
    }
    for (const element of elements) {
      if (element.tagName.toLowerCase() !== 'path') continue
      const id = element.id
      if (id !== '' && ALL_SLOTS.includes(id as Slug)) return element
    }
    return null
  }

  /**
   * Point final d'un déplacement : ratios 0..1 du cadre + tiercelle verticale
   * (via le `bbox` du path sous le point, comme au clic) + zone plaçable
   * résolue (`null` si le point tombe hors zone plaçable).
   */
  const resolveDrop = (
    clientX: number,
    clientY: number,
    fallbackX: number,
    fallbackY: number,
  ): { point: PlacementPoint; zone: PlacementZone | null } => {
    const element = containerRef.current
    const rect = element?.getBoundingClientRect()
    const measurable = rect !== undefined && rect.width > 0 && rect.height > 0
    const x = measurable ? clamp01((clientX - rect.left) / rect.width) : fallbackX
    const y = measurable ? clamp01((clientY - rect.top) / rect.height) : fallbackY

    const path = measurable ? pathAtScreenPoint(clientX, clientY) : null
    const slug = path?.id ?? ''
    const zone = slug === '' ? null : zoneFor(callbacksRef.current.view, slug)

    let part = positionPart(y)
    const bbox = path === null ? null : bboxOf(path)
    if (bbox !== null && bbox.height > 0) {
      const viewBox = VIEW_BOXES[callbacksRef.current.view]
      const yUser = viewBox.y + y * viewBox.h
      part = positionPart((yUser - bbox.y) / bbox.height)
    }
    return { point: { x, y, part }, zone }
  }

  // Filet de sécurité : sans capture du pointeur (jsdom, navigateur exotique),
  // un `pointerup` hors du marqueur laisserait le drag bloqué à la dernière
  // position. Les listeners React du marqueur (capture active) traitent le drop
  // avant ce listener `window` (phase de bubbling) : il ne fait rien dans ce
  // cas et ne nettoie que les drags orphelins.
  useEffect(() => {
    const handleWindowPointerUp = () => {
      if (dragRef.current === null) return
      dragRef.current = null
      setDrag(null)
    }
    window.addEventListener('pointerup', handleWindowPointerUp)
    return () => window.removeEventListener('pointerup', handleWindowPointerUp)
  }, [])

  // Clic natif sur le conteneur : le `path` cliqué porte son slug en `id`
  // (library) ; le point est converti en ratios du cadre rendu. Un `pointerdown`
  // arbitre le drapeau `dragMovedRef` (remis à zéro à chaque appui : un clic
  // simple sur une zone après un drag reste valide).
  useEffect(() => {
    const element = containerRef.current
    if (element === null) return

    const handlePointerDown = () => {
      dragMovedRef.current = false
    }

    const handleClick = (event: Event) => {
      // Click qui termine un drag : ni sélection ni ajout de capteur.
      if (dragMovedRef.current) return
      const mouse = event as MouseEvent
      const target = mouse.target
      if (!(target instanceof Element)) return
      const path = target.closest('path')
      const slug = path?.id ?? ''
      if (slug === '') return

      const zone = zoneFor(callbacksRef.current.view, slug)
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
        const viewBox = VIEW_BOXES[callbacksRef.current.view]
        const yUser = viewBox.y + y * viewBox.h
        part = positionPart((yUser - bbox.y) / bbox.height)
      }
      callbacksRef.current.onZonePress(zone, { x, y, part })
    }

    element.addEventListener('pointerdown', handlePointerDown)
    element.addEventListener('click', handleClick)
    return () => {
      element.removeEventListener('pointerdown', handlePointerDown)
      element.removeEventListener('click', handleClick)
    }
  }, [])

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

        {/* Marqueurs des capteurs posés (cette vue uniquement) : cliquables
            (sélection), déplaçables au pointeur (glisser-déposer) et aux
            flèches (focus + Maj = pas large). */}
        <div className="pointer-events-none absolute inset-0">
          {markers.map((marker, index) => {
            const selected = marker.key === selectedKey
            const dragging = drag !== null && drag.key === marker.key
            const position = dragging && drag !== null ? drag : marker
            return (
              <button
                key={marker.key}
                type="button"
                aria-pressed={selected}
                aria-label={t('setups.visual.markerLabel', {
                  number: index + 1,
                  muscle: marker.muscleName,
                })}
                onPointerDown={(event) => {
                  if (event.pointerType === 'mouse' && event.button !== 0) return
                  // Capture : les mouvements suivants atteignent le marqueur
                  // même si le pointeur quitte son cadre (jsdom : absent →
                  // gardé, le drag reste fonctionnel tant que le pointeur
                  // survole le marqueur).
                  if (typeof event.currentTarget.setPointerCapture === 'function') {
                    try {
                      event.currentTarget.setPointerCapture(event.pointerId)
                    } catch {
                      // ignore : capture non supportée pour ce pointeur
                    }
                  }
                  dragRef.current = {
                    key: marker.key,
                    pointerId: event.pointerId,
                    startX: event.clientX,
                    startY: event.clientY,
                    moved: false,
                  }
                }}
                onPointerMove={(event) => {
                  const active = dragRef.current
                  if (active === null || active.key !== marker.key) return
                  if (!active.moved) {
                    const distance = Math.hypot(
                      event.clientX - active.startX,
                      event.clientY - active.startY,
                    )
                    if (distance < DRAG_THRESHOLD_PX) return
                    active.moved = true
                  }
                  const rect = containerRef.current?.getBoundingClientRect()
                  if (rect === undefined || rect.width === 0 || rect.height === 0) return
                  setDrag({
                    key: marker.key,
                    x: clamp01((event.clientX - rect.left) / rect.width),
                    y: clamp01((event.clientY - rect.top) / rect.height),
                  })
                }}
                onPointerUp={(event) => {
                  const active = dragRef.current
                  if (active === null || active.key !== marker.key) return
                  dragRef.current = null
                  setDrag(null)
                  if (!active.moved) return // Clic simple : géré par `onClick`.
                  dragMovedRef.current = true
                  const { point, zone } = resolveDrop(
                    event.clientX,
                    event.clientY,
                    marker.x,
                    marker.y,
                  )
                  onMarkerMove(marker.key, point, zone)
                }}
                onPointerCancel={() => {
                  dragRef.current = null
                  setDrag(null)
                }}
                onClick={(event) => {
                  event.stopPropagation()
                  if (dragMovedRef.current) return // Drag terminé : pas une sélection.
                  onMarkerSelect(marker.key)
                }}
                onKeyDown={(event) => {
                  const step = event.shiftKey ? KEYBOARD_MOVE_STEP_LARGE : KEYBOARD_MOVE_STEP
                  let dx = 0
                  let dy = 0
                  if (event.key === 'ArrowLeft') dx = -step
                  else if (event.key === 'ArrowRight') dx = step
                  else if (event.key === 'ArrowUp') dy = -step
                  else if (event.key === 'ArrowDown') dy = step
                  else return
                  event.preventDefault()
                  event.stopPropagation()
                  const x = round4(clamp01(marker.x + dx))
                  const y = round4(clamp01(marker.y + dy))
                  const rect = containerRef.current?.getBoundingClientRect()
                  const measurable = rect !== undefined && rect.width > 0 && rect.height > 0
                  // Point écran de la nouvelle position (hit-test navigateur) ;
                  // en jsdom (rect nul) le repli ratio suffit (zone `null`).
                  const { point, zone } = resolveDrop(
                    measurable ? rect.left + x * rect.width : Number.NaN,
                    measurable ? rect.top + y * rect.height : Number.NaN,
                    x,
                    y,
                  )
                  onMarkerMove(marker.key, point, zone)
                }}
                // Couleur : `foreground` (jamais `primary`) — en sombre le volt de
                // `primary` est LA teinte du muscle mis en avant (categorical[0]
                // = chart-1 = volt) : le marqueur y serait invisible. `foreground`
                // vaut quasi-noir en clair (apparence inchangée) et blanc en sombre
                // (contraste maximal sur le volt ET sur le fond profond).
                className={cn(
                  'pointer-events-auto absolute flex -translate-x-1/2 -translate-y-1/2 touch-none items-center justify-center rounded-full border-2 shadow-sm transition-transform duration-(--duration-fast)',
                  'cursor-grab active:cursor-grabbing',
                  'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring',
                  selected
                    ? 'size-5 border-foreground bg-foreground/25'
                    : 'size-4 border-foreground/70 bg-background/90 hover:scale-110',
                  dragging && 'scale-125',
                )}
                style={{ left: pct(position.x), top: pct(position.y) }}
              >
                <span
                  aria-hidden="true"
                  className={cn(
                    'rounded-full',
                    selected ? 'size-2 bg-foreground' : 'size-1.5 bg-foreground/70',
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
