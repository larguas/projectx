/**
 * F12 — Wrapper React d'uPlot pour un canal de signal (brief B).
 *
 * Cycle de vie : instance créée dans `useEffect`, `destroy()` au démontage.
 * Recréation UNIQUEMENT quand `plotId` ou le thème résolu change ; sinon mise
 * à jour incrémentale (`setData` / `setScale('x', …)` / `setSize`) — jamais de
 * recréation pour données, fenêtre ou taille.
 *
 * Interactions souris gérées ici (pointerevents sur le wrapper), pas via le
 * drag interne d'uPlot : glisser = sélection de plage, molette = zoom ×/÷ 1.25
 * centré sur l'abscisse du curseur, Maj/bouton central = pan, double-clic =
 * reset. Clavier complet sur le wrapper (tabIndex=0, role="application").
 *
 * Deux modes de rendu :
 * - simple : `series` (un canal, enveloppe min/max + deux courbes) ;
 * - superposé : `overlay` (plusieurs canaux dans le même panneau, temps communs,
 *   une paire max/min par canal, sans bande d'enveloppe). Le nombre de colonnes
 *   uPlot change avec le mode → recréation de l'instance quand il change.
 *
 * Pas de chaîne i18n : tout texte localisé arrive par props (`ariaLabel`,
 * `label`) ; seuls des formats numériques purs (`m:ss`, secondes, valeurs).
 */
import { useCallback, useEffect, useRef, useState } from 'react'
import type { KeyboardEvent as ReactKeyboardEvent, PointerEvent as ReactPointerEvent } from 'react'
import uPlot from 'uplot'

import { useTheme } from '../../components/theme/ThemeProvider'
import { chartAxisFont, readChartTheme, uplotBaseOptions, withAlpha } from '../../lib/chart-theme'
import type { ChartTheme } from '../../lib/chart-theme'
import {
  annotationMarkersInWindow,
  clipPhasesToWindow,
  closestTimeIndex,
  markersInWindow,
} from './clip'
import {
  broadcastCursorX,
  isInCursorBroadcast,
  registerCursorPlot,
  unregisterCursorPlot,
} from './cursorSync'
import { DEFAULT_HEIGHT_PX } from './PlotResizer'
import type {
  ActivationPhase,
  AnnotationMarker,
  RepetitionMarker,
  SignalChannelSeries,
  SignalOverlayChannel,
  SignalWindow,
} from './types'

export interface SignalPlotProps {
  /** Id stable (export PNG, tests). */
  plotId: string
  /** Libellé du canal (déjà localisé par l'appelant) — mode simple uniquement. */
  label?: string
  /** Couleur résolue (l'appelant lit le token `--chart-N`) — mode simple. En mode superposé, sert de repli pour les bandes d'activation. */
  color?: string
  /** Mode simple : `null` = pas de données pour ce canal (état partiel) : rien n'est dessiné. Ignoré en mode superposé. */
  series?: SignalChannelSeries | null
  /**
   * Mode superposé (spec F12 «superposer des canaux») : plusieurs canaux dans
   * le même panneau, axe temps commun, une paire de courbes max/min par canal,
   * sans bande d'enveloppe. Quand ce tableau est non vide, `series`/`label`/
   * `color` sont ignorés (sauf repli de couleur ci-dessus).
   */
  overlay?: readonly SignalOverlayChannel[]
  /** Plage x visible (secondes). */
  window: SignalWindow
  /** Étendue totale (clamping du pan/zoom) — optionnel. */
  fullRange?: SignalWindow
  /** Unités y (infobulle + label d'axe). */
  units?: string
  /** Hauteur en px (défaut {@link DEFAULT_HEIGHT_PX}). */
  heightPx?: number
  /** Bandes d'activation translucides. */
  phases?: readonly ActivationPhase[]
  /** Marqueurs numérotés verticaux (répétitions). */
  reps?: readonly RepetitionMarker[]
  /** Marqueurs verticaux typés (set_*, note, artifact…). */
  annotations?: readonly AnnotationMarker[]
  /** Fetch en cours : léger voile par-dessus (pas de recréation). */
  loading?: boolean
  /** Groupe de curseur synchronisé (optionnel). */
  cursorGroupId?: string
  /** Libellé ARIA localisé fourni par l'appelant. */
  ariaLabel: string
  /** Zoom glisser / molette / clavier. */
  onWindowChange?: (window: SignalWindow) => void
  /** Double-clic / Échap. */
  onReset?: () => void
  /** Largeur réelle en px (l'appelant calcule max_points ≈ 2×largeur). */
  onResize?: (widthPx: number) => void
}

const EMPTY_OVERLAYS: readonly SignalOverlayChannel[] = []
/** Span minimal après zoom/clamping (secondes). */
const MIN_SPAN_S = 0.05
/** Facteur de zoom par cran de molette ou touche +/-. */
const ZOOM_FACTOR = 1.25
/** Facteur de zoom PageUp/PageDown. */
const PAGE_ZOOM_FACTOR = 4
/** Pas du curseur au clavier : span / 50 (×10 avec Maj). */
const KEY_STEP_DIVISOR = 50
/** Largeur minimale (px) pour qu'un glisser devienne une sélection. */
const DRAG_MIN_PX = 8

/** Format numérique des ticks x : secondes → `m:ss` (pas de chaîne i18n). */
function formatTimeS(seconds: number): string {
  const total = Math.max(0, Math.round(seconds))
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`
}

/** Données uPlot : `[times, maxSeries, minSeries]` (série 0 = axe x). */
function buildData(series: SignalChannelSeries | null): [number[], number[], number[]] {
  if (!series || series.times.length === 0) return [[], [], []]
  return [series.times, series.max, series.min]
}

/**
 * Clé de contenu O(1) d'une série (longueur + bornes temporelles + valeurs
 * extrêmes des séries min/max) : évite les `setData` inutiles quand l'appelant
 * passe une nouvelle référence au même contenu, tout en détectant un changement
 * de valeurs à temps identiques.
 */
function dataKey(series: SignalChannelSeries | null): string {
  if (!series || series.times.length === 0) return 'empty'
  const n = series.times.length
  return [
    n,
    series.times[0],
    series.times[n - 1],
    series.min[0],
    series.max[0],
    series.min[n - 1],
    series.max[n - 1],
  ].join(':')
}

/**
 * Données uPlot du mode superposé : `[temps, max₁, min₁, …, maxₙ, minₙ]`.
 * Les temps de référence viennent du premier canal non vide ; un canal dont la
 * longueur diffère reçoit des colonnes null (non tracé — jamais d'alignement
 * inventé). Sans aucun canal : matrice vide, comme le mode simple.
 */
function buildOverlayData(overlays: readonly SignalOverlayChannel[]): uPlot.AlignedData {
  const ref = overlays.find((o) => o.series && o.series.times.length > 0)?.series ?? null
  if (!ref) {
    const data: [number[], ...(number | null)[][]] = [
      [],
      ...overlays.map(() => [] as (number | null)[]),
    ]
    return data
  }
  const times = ref.times
  const yCols: (number | null)[][] = []
  for (const o of overlays) {
    const s = o.series
    const aligned = !!s && s.times.length === times.length
    yCols.push(aligned ? [...(s as SignalChannelSeries).max] : times.map(() => null))
    yCols.push(aligned ? [...(s as SignalChannelSeries).min] : times.map(() => null))
  }
  const data: [number[], ...(number | null)[][]] = [times, ...yCols]
  return data
}

/** Clé de contenu O(n) du mode superposé (une clé par canal). */
function overlayDataKey(overlays: readonly SignalOverlayChannel[]): string {
  return overlays.map((o) => dataKey(o.series ?? null)).join('|')
}

function windowKey(window: SignalWindow): string {
  return `${window.startS}:${window.endS}`
}

/**
 * Clampe une fenêtre : span ≥ MIN_SPAN_S, puis dans `fullRange` si fournie,
 * sinon départ ≥ 0. Retourne la même borne inchangée si déjà valide.
 */
function clampWindow(window: SignalWindow, fullRange: SignalWindow | undefined): SignalWindow {
  let startS = window.startS
  let endS = window.endS
  if (endS - startS < MIN_SPAN_S) {
    const center = (startS + endS) / 2
    startS = center - MIN_SPAN_S / 2
    endS = center + MIN_SPAN_S / 2
  }
  if (fullRange) {
    if (endS - startS >= fullRange.endS - fullRange.startS) {
      return { startS: fullRange.startS, endS: fullRange.endS }
    }
    if (startS < fullRange.startS) {
      const shift = fullRange.startS - startS
      startS += shift
      endS += shift
    }
    if (endS > fullRange.endS) {
      const shift = endS - fullRange.endS
      startS -= shift
      endS -= shift
    }
  } else if (startS < 0) {
    const shift = -startS
    startS += shift
    endS += shift
  }
  return { startS, endS }
}

/**
 * Bande remplie entre min et max (~12 % d'opacité de la couleur du canal).
 * Coordonnées canvas (pixels device) : `valToPos(…, true)` + bbox. Chemin :
 * max croissant puis min décroissant.
 */
function drawEnvelope(self: uPlot, color: string): void {
  const times = self.data[0]
  const n = times.length
  if (n < 2) return
  // AlignedData : cellules nullables. On ne dessine que les points complets
  // et finis (temps + min + max), sinon le chemin s'effondre en NaN.
  const xs: number[] = []
  const yHi: number[] = []
  const yLo: number[] = []
  for (let i = 0; i < n; i++) {
    const t = times[i]
    const hi = self.data[1][i]
    const lo = self.data[2][i]
    if (typeof t !== 'number' || typeof hi !== 'number' || typeof lo !== 'number') continue
    if (!Number.isFinite(t) || !Number.isFinite(hi) || !Number.isFinite(lo)) continue
    xs.push(self.valToPos(t, 'x', true))
    yHi.push(self.valToPos(hi, 'y', true))
    yLo.push(self.valToPos(lo, 'y', true))
  }
  if (xs.length < 2) return
  const ctx = self.ctx
  ctx.save()
  ctx.beginPath()
  for (let k = 0; k < xs.length; k++) {
    if (k === 0) ctx.moveTo(xs[k], yHi[k])
    else ctx.lineTo(xs[k], yHi[k])
  }
  for (let k = xs.length - 1; k >= 0; k--) {
    ctx.lineTo(xs[k], yLo[k])
  }
  ctx.closePath()
  ctx.fillStyle = withAlpha(color, 0.12)
  ctx.fill()
  ctx.restore()
}

/**
 * Surcouches verticales : bandes d'activation (couleur du canal, ~15 %),
 * annotations (lignes fines, pointillées pour `artifact`), répétitions
 * (ligne + numéro). Seuls les éléments dans la fenêtre sont dessinés.
 */
function drawOverlays(
  self: uPlot,
  theme: ChartTheme,
  window: SignalWindow,
  color: string,
  phases: readonly ActivationPhase[],
  reps: readonly RepetitionMarker[],
  annotations: readonly AnnotationMarker[],
): void {
  const ctx = self.ctx
  const left = self.bbox.left
  const top = self.bbox.top
  const right = left + self.bbox.width
  const bottom = top + self.bbox.height
  if (right <= left || bottom <= top) return

  for (const phase of clipPhasesToWindow(phases, window)) {
    const x0 = self.valToPos(phase.startS, 'x', true)
    const x1 = self.valToPos(phase.endS, 'x', true)
    ctx.fillStyle = withAlpha(color, 0.15)
    ctx.fillRect(x0, top, Math.max(1, x1 - x0), bottom - top)
  }

  const lineWidth = Math.max(1, uPlot.pxRatio)
  for (const annotation of annotationMarkersInWindow(annotations, window)) {
    const x = self.valToPos(annotation.offsetS, 'x', true)
    ctx.save()
    ctx.strokeStyle = withAlpha(theme.foreground, 0.5)
    ctx.lineWidth = lineWidth
    if (annotation.kind === 'artifact') {
      ctx.setLineDash([4 * uPlot.pxRatio, 3 * uPlot.pxRatio])
    }
    ctx.beginPath()
    ctx.moveTo(x, top)
    ctx.lineTo(x, bottom)
    ctx.stroke()
    ctx.restore()
  }

  const fontSize = Math.round(10 * uPlot.pxRatio)
  for (const rep of markersInWindow(reps, window)) {
    const x = self.valToPos(rep.timeS, 'x', true)
    ctx.save()
    ctx.strokeStyle = withAlpha(theme.foreground, 0.7)
    ctx.lineWidth = lineWidth
    ctx.beginPath()
    ctx.moveTo(x, top)
    ctx.lineTo(x, bottom)
    ctx.stroke()
    ctx.fillStyle = theme.mutedForeground
    ctx.font = `${fontSize}px ${theme.font}`
    ctx.textBaseline = 'top'
    ctx.fillText(String(rep.index), x + 3 * uPlot.pxRatio, top + 2 * uPlot.pxRatio)
    ctx.restore()
  }
}

/** Valeur d'infobulle : précision réduite pour les grandes amplitudes. */
function formatValue(value: number): string {
  if (!Number.isFinite(value)) return '—'
  return Math.abs(value) >= 100 ? value.toFixed(0) : value.toFixed(1)
}

/** Valeurs d'un canal au bucket le plus proche du curseur. */
interface CursorRow {
  label: string
  minV: number
  maxV: number
}

/** Position du curseur connue (temps, s) + valeurs par canal au bucket le plus proche. */
interface CursorState {
  xPx: number
  timeS: number
  rows: CursorRow[]
}

interface DragState {
  pointerId: number
  mode: 'select' | 'pan'
  /** Abscisse initiale, relative à la zone de tracé (espace posToVal). */
  startX: number
  startWindow: SignalWindow
}

export function SignalPlot(props: SignalPlotProps) {
  const { resolved } = useTheme()
  const wrapperRef = useRef<HTMLDivElement>(null)
  const upRef = useRef<uPlot | null>(null)

  // Props toujours à jour pour les callbacks stables (wheel, RO, pointeurs).
  const propsRef = useRef(props)
  propsRef.current = props
  const themeRef = useRef<ChartTheme | null>(null)

  const [cursor, setCursorState] = useState<CursorState | null>(null)
  const [selection, setSelection] = useState<{ x0: number; x1: number } | null>(null)
  const cursorTimeRef = useRef<number | null>(null)
  const dragRef = useRef<DragState | null>(null)
  const lastDataKeyRef = useRef('')
  const lastWindowKeyRef = useRef('')

  /** Hook uPlot `setCursor` : infobulle + broadcast du groupe de curseur. */
  const handleSetCursorHook = useCallback((self: uPlot) => {
    const p = propsRef.current
    const left = self.cursor.left
    if (typeof left !== 'number' || !Number.isFinite(left) || left < 0) {
      cursorTimeRef.current = null
      setCursorState(null)
      return
    }
    const timeS = self.posToVal(left, 'x')
    cursorTimeRef.current = timeS
    // Infobulle : valeur par canal (mode superposé → une ligne par canal visible).
    const rows: CursorRow[] = []
    const overlays = p.overlay ?? EMPTY_OVERLAYS
    if (overlays.length > 0) {
      for (const o of overlays) {
        const s = o.series
        if (!s || s.times.length === 0) continue
        const idx = closestTimeIndex(s.times, timeS)
        if (idx >= 0) rows.push({ label: o.label, minV: s.min[idx], maxV: s.max[idx] })
      }
    } else {
      const s = p.series
      if (s && s.times.length > 0) {
        const idx = closestTimeIndex(s.times, timeS)
        if (idx >= 0) rows.push({ label: p.label ?? '', minV: s.min[idx], maxV: s.max[idx] })
      }
    }
    setCursorState({ xPx: left, timeS, rows })
    // Anti-boucle : pas de rebroadcast pendant un broadcast reçu.
    if (p.cursorGroupId && !isInCursorBroadcast()) {
      broadcastCursorX(p.cursorGroupId, p.plotId, timeS)
    }
  }, [])

  /** Zoom ×/÷ `factor` centré sur l'abscisse du curseur (ou centre). */
  const applyZoom = useCallback((anchorTimeS: number, factor: number) => {
    const p = propsRef.current
    if (!p.onWindowChange) return
    const span = p.window.endS - p.window.startS
    if (!(span > 0)) return
    const newSpan = span / factor
    const next = clampWindow(
      { startS: anchorTimeS - newSpan / 2, endS: anchorTimeS + newSpan / 2 },
      p.fullRange,
    )
    if (next.startS === p.window.startS && next.endS === p.window.endS) return
    p.onWindowChange(next)
  }, [])

  /** clientX → abscisse relative à la zone de tracé uPlot (`.u-over` si présente). */
  const toPlotX = useCallback((clientX: number): number => {
    const wrapper = wrapperRef.current
    if (!wrapper) return clientX
    const target = wrapper.querySelector<HTMLElement>('.u-over') ?? wrapper
    const rect = target.getBoundingClientRect()
    return clientX - rect.left
  }, [])

  /** Options uPlot complètes (thème lu des tokens au moment de la création). */
  const buildOptions = useCallback((): uPlot.Options => {
    const p = propsRef.current
    const theme = readChartTheme()
    themeRef.current = theme
    const axisFont = chartAxisFont(theme)
    const base = uplotBaseOptions(theme)
    // uPlot 1.6.x : `width` est obligatoire (pas d'auto-détection du target).
    const w = wrapperRef.current?.clientWidth ?? 0
    const color = p.color ?? theme.foreground
    const overlays = p.overlay ?? EMPTY_OVERLAYS
    return {
      ...base,
      height: p.heightPx ?? DEFAULT_HEIGHT_PX,
      width: Math.max(1, w),
      // Légende uPlot désactivée : elle chevauche le panneau suivant et est
      // redondante (en-tête du panneau + infobulle au survol).
      legend: { show: false },
      scales: {
        // x : bornes fixes = fenêtre (pas de pan natif) ; y : autoscale
        // (mode superposé : tous les canaux sur l'échelle commune).
        // `range` en fonction, PAS tableau : uPlot rappelle cette fonction à
        // chaque `setScale('x', …)` (branche série 0 de `setScales`) et à
        // l'init ; un tableau convertirait la fenêtre du moment de la création
        // en constante et écraserait tout zoom (échelle x gelée). On lit donc
        // la fenêtre en direct via `propsRef` au moment de l'appel.
        x: {
          range: () => [propsRef.current.window.startS, propsRef.current.window.endS],
        },
        y: { auto: true },
      },
      series: [
        {}, // série 0 : axe x, non tracée
        ...(overlays.length > 0
          ? overlays.flatMap((o) => [
              { label: o.label, stroke: o.color, width: 1.5, fill: 'transparent' as const },
              {
                label: '',
                stroke: withAlpha(o.color, 0.45),
                width: 1,
                fill: 'transparent' as const,
              },
            ])
          : [
              { label: p.label ?? '', stroke: color, width: 1.5, fill: 'transparent' as const },
              { label: '', stroke: withAlpha(color, 0.45), width: 1, fill: 'transparent' as const },
            ]),
      ],
      // Les tableaux d'options sont remplacés (pas fusionnés) : tout est repris ici.
      axes: [
        {
          scale: 'x',
          stroke: theme.border,
          font: axisFont,
          ticks: { show: false },
          grid: { show: false },
          values: (_self: uPlot, vals: number[]) => vals.map((v) => formatTimeS(v)),
        },
        {
          scale: 'y',
          // uPlot : side 0 = HAUT, 3 = GAUCHE. Sans `side`, l'axe y partirait
          // en bande horizontale au-dessus du tracé (et écraserait les libellés).
          side: 3,
          stroke: theme.border,
          font: axisFont,
          label: p.units || undefined,
          ticks: { show: true, size: 4, stroke: theme.grid, width: 1 },
          grid: { show: true, stroke: theme.grid, width: 1 },
        },
      ],
      hooks: {
        draw: [
          (self: uPlot) => {
            const cur = propsRef.current
            const th = themeRef.current ?? readChartTheme()
            const ov = cur.overlay ?? EMPTY_OVERLAYS
            // Bande d'enveloppe min/max uniquement en mode simple.
            if (ov.length === 0) {
              drawEnvelope(self, cur.color ?? th.foreground)
            }
            // Bandes d'activation : couleur du canal (simple) ou du premier
            // canal superposé (repli : premier plan).
            const phaseColor = cur.color ?? ov[0]?.color ?? th.foreground
            drawOverlays(
              self,
              th,
              cur.window,
              phaseColor,
              cur.phases ?? [],
              cur.reps ?? [],
              cur.annotations ?? [],
            )
          },
        ],
        setCursor: [handleSetCursorHook],
      },
    }
  }, [handleSetCursorHook])

  // Nombre de colonnes uPlot : 3 en mode simple, 1 + 2N en superposé.
  const overlayCount = (props.overlay ?? EMPTY_OVERLAYS).length
  const modeKey = overlayCount > 0 ? `o${overlayCount}` : 's'

  // Cycle de vie : recréation UNIQUEMENT si plotId, thème résolu ou mode
  // (nombre de colonnes) change.
  useEffect(() => {
    const wrapper = wrapperRef.current
    if (!wrapper) return
    const p = propsRef.current
    const ov = p.overlay ?? EMPTY_OVERLAYS
    const data: uPlot.AlignedData =
      ov.length > 0 ? buildOverlayData(ov) : buildData(p.series ?? null)
    const up = new uPlot(buildOptions(), data, wrapper)
    // Le canvas (pas le root) doit porter l'id stable pour l'export PNG.
    const canvas = up.root.querySelector('canvas')
    if (canvas) {
      canvas.id = p.plotId
      canvas.setAttribute('data-signal-plot-canvas', '')
    }
    lastDataKeyRef.current = ov.length > 0 ? overlayDataKey(ov) : dataKey(p.series ?? null)
    lastWindowKeyRef.current = windowKey(p.window)
    upRef.current = up
    if (p.cursorGroupId) {
      registerCursorPlot(p.cursorGroupId, p.plotId, up)
    }
    return () => {
      const cur = propsRef.current
      if (cur.cursorGroupId) {
        unregisterCursorPlot(cur.cursorGroupId, cur.plotId)
      }
      up.destroy()
      upRef.current = null
    }
    // Volontaire : la recréation ne doit dépendre que de plotId, du thème résolu
    // et du mode (nombre de colonnes) ; le reste passe par les refs.
  }, [props.plotId, resolved, buildOptions, modeKey])

  // Données changées → setData incrémental (pas de recréation).
  useEffect(() => {
    const up = upRef.current
    if (!up) return
    const ov = props.overlay ?? EMPTY_OVERLAYS
    if (ov.length > 0) {
      const key = overlayDataKey(ov)
      if (key === lastDataKeyRef.current) return
      lastDataKeyRef.current = key
      up.setData(buildOverlayData(ov), false)
    } else {
      const key = dataKey(props.series ?? null)
      if (key === lastDataKeyRef.current) return
      lastDataKeyRef.current = key
      up.setData(buildData(props.series ?? null), false)
    }
  }, [props.series, props.overlay])

  // Fenêtre changée → setScale x incrémental (y auto-re-range sur la fenêtre).
  useEffect(() => {
    const up = upRef.current
    if (!up) return
    const key = windowKey(props.window)
    if (key === lastWindowKeyRef.current) return
    lastWindowKeyRef.current = key
    up.setScale('x', { min: props.window.startS, max: props.window.endS })
  }, [props.window])

  // Hauteur changée → setSize incrémental.
  useEffect(() => {
    const up = upRef.current
    const wrapper = wrapperRef.current
    if (!up || !wrapper || wrapper.clientWidth <= 0) return
    up.setSize({ width: wrapper.clientWidth, height: props.heightPx ?? DEFAULT_HEIGHT_PX })
  }, [props.heightPx])

  // Marque `data-empty` (l'appelant affiche son propre état vide).
  useEffect(() => {
    const wrapper = wrapperRef.current
    if (!wrapper) return
    const ov = props.overlay ?? EMPTY_OVERLAYS
    const empty =
      ov.length > 0
        ? !ov.some((o) => o.series && o.series.times.length > 0)
        : !props.series || props.series.times.length === 0
    if (empty) wrapper.setAttribute('data-empty', 'true')
    else wrapper.removeAttribute('data-empty')
  }, [props.series, props.overlay])

  // Redimensionnement : ResizeObserver sur le wrapper → setSize + onResize.
  useEffect(() => {
    const wrapper = wrapperRef.current
    if (!wrapper) return
    const observer = new ResizeObserver((entries) => {
      for (const entry of entries) {
        const width = Math.round(entry.contentRect.width)
        if (width <= 0) continue
        upRef.current?.setSize({ width, height: propsRef.current.heightPx ?? DEFAULT_HEIGHT_PX })
        propsRef.current.onResize?.(width)
      }
    })
    observer.observe(wrapper)
    return () => observer.disconnect()
  }, [])

  // Molette : zoom non-passif (preventDefault), centré sur l'abscisse du curseur.
  useEffect(() => {
    const wrapper = wrapperRef.current
    if (!wrapper) return
    const onWheel = (event: WheelEvent) => {
      event.preventDefault()
      const up = upRef.current
      if (!up) return
      const p = propsRef.current
      const rect = wrapper.getBoundingClientRect()
      const width = Math.max(rect.width, 1)
      const cursorLeft = up.cursor.left
      let anchorTimeS: number
      if (
        typeof cursorLeft === 'number' &&
        Number.isFinite(cursorLeft) &&
        cursorLeft >= 0 &&
        cursorLeft <= width
      ) {
        anchorTimeS = up.posToVal(Math.min(Math.max(cursorLeft, 0), width), 'x')
      } else {
        anchorTimeS = (p.window.startS + p.window.endS) / 2
      }
      applyZoom(anchorTimeS, event.deltaY < 0 ? ZOOM_FACTOR : 1 / ZOOM_FACTOR)
    }
    wrapper.addEventListener('wheel', onWheel, { passive: false })
    return () => wrapper.removeEventListener('wheel', onWheel)
  }, [applyZoom])

  // Sélection par glisser (bouton gauche) / pan (Maj ou bouton central).
  const handlePointerDown = useCallback(
    (event: ReactPointerEvent<HTMLDivElement>) => {
      if (event.button !== 0 && event.button !== 1) return
      if (!upRef.current) return
      const startX = toPlotX(event.clientX)
      dragRef.current = {
        pointerId: event.pointerId,
        mode: event.button === 1 || event.shiftKey ? 'pan' : 'select',
        startX,
        startWindow: propsRef.current.window,
      }
      if (dragRef.current.mode === 'select') {
        setSelection({ x0: startX, x1: startX })
      }
      try {
        event.currentTarget.setPointerCapture(event.pointerId)
      } catch {
        // jsdom sans implémentation : le drag reste fonctionnel sans capture.
      }
    },
    [toPlotX],
  )

  const handlePointerMove = useCallback(
    (event: ReactPointerEvent<HTMLDivElement>) => {
      const drag = dragRef.current
      if (!drag || event.pointerId !== drag.pointerId) return
      if (drag.mode === 'select') {
        setSelection({ x0: drag.startX, x1: toPlotX(event.clientX) })
      }
    },
    [toPlotX],
  )

  const handlePointerUp = useCallback(
    (event: ReactPointerEvent<HTMLDivElement>) => {
      const drag = dragRef.current
      if (!drag || event.pointerId !== drag.pointerId) return
      dragRef.current = null
      try {
        event.currentTarget.releasePointerCapture(event.pointerId)
      } catch {
        // déjà relâchée (ou non capturée sous jsdom).
      }
      const up = upRef.current
      const p = propsRef.current
      if (!up || !p.onWindowChange) return
      const x = toPlotX(event.clientX)

      if (drag.mode === 'select') {
        setSelection(null)
        if (Math.abs(x - drag.startX) <= DRAG_MIN_PX) return
        const startS = up.posToVal(Math.min(drag.startX, x), 'x')
        const endS = up.posToVal(Math.max(drag.startX, x), 'x')
        if (!Number.isFinite(startS) || !Number.isFinite(endS)) return
        p.onWindowChange(clampWindow({ startS, endS }, p.fullRange))
      } else if (Math.abs(x - drag.startX) > 0.5) {
        // Pan : dx px → dt via posToVal ; le contenu suit le pointeur.
        const dt = up.posToVal(drag.startX, 'x') - up.posToVal(x, 'x')
        if (!Number.isFinite(dt) || dt === 0) return
        p.onWindowChange(
          clampWindow(
            { startS: drag.startWindow.startS + dt, endS: drag.startWindow.endS + dt },
            p.fullRange,
          ),
        )
      }
    },
    [toPlotX],
  )

  const handlePointerCancel = useCallback((event: ReactPointerEvent<HTMLDivElement>) => {
    if (dragRef.current?.pointerId !== event.pointerId) return
    dragRef.current = null
    setSelection(null)
  }, [])

  // Clavier : curseur, zoom, reset. Les touches gérées font preventDefault.
  const handleKeyDown = useCallback(
    (event: ReactKeyboardEvent<HTMLDivElement>) => {
      const up = upRef.current
      const p = propsRef.current
      const span = p.window.endS - p.window.startS
      if (!(span > 0)) return

      const moveCursorTo = (timeS: number) => {
        if (!up) return
        const clamped = Math.min(Math.max(timeS, p.window.startS), p.window.endS)
        up.setCursor({ left: up.valToPos(clamped, 'x'), top: -10 }, true)
      }

      const cursorTimeS =
        cursorTimeRef.current != null && Number.isFinite(cursorTimeRef.current)
          ? cursorTimeRef.current
          : (p.window.startS + p.window.endS) / 2
      const step = (span / KEY_STEP_DIVISOR) * (event.shiftKey ? 10 : 1)

      switch (event.key) {
        case 'ArrowLeft':
          event.preventDefault()
          moveCursorTo(cursorTimeS - step)
          break
        case 'ArrowRight':
          event.preventDefault()
          moveCursorTo(cursorTimeS + step)
          break
        case '+':
        case '=':
          event.preventDefault()
          applyZoom(cursorTimeS, ZOOM_FACTOR)
          break
        case '-':
        case '_':
          event.preventDefault()
          applyZoom(cursorTimeS, 1 / ZOOM_FACTOR)
          break
        case 'PageUp':
          event.preventDefault()
          applyZoom(cursorTimeS, PAGE_ZOOM_FACTOR)
          break
        case 'PageDown':
          event.preventDefault()
          applyZoom(cursorTimeS, 1 / PAGE_ZOOM_FACTOR)
          break
        case 'Home':
          event.preventDefault()
          moveCursorTo(p.window.startS)
          break
        case 'End':
          event.preventDefault()
          moveCursorTo(p.window.endS)
          break
        case 'Escape':
          event.preventDefault()
          p.onReset?.()
          break
      }
    },
    [applyZoom],
  )

  const heightPx = props.heightPx ?? DEFAULT_HEIGHT_PX
  const wrapperWidth = wrapperRef.current?.clientWidth ?? 0
  // L'infobulle bascule de côté au-delà de ~2/3 de la largeur.
  const flipTooltip = cursor != null && cursor.xPx > wrapperWidth * 0.65

  return (
    // Widget canvas : pointeur + clavier sur le conteneur (rôle « application »,
    // pattern ARIA APG) ; jsx-a11y ne reconnaît pas ce rôle comme interactif.
    // eslint-disable-next-line jsx-a11y/no-noninteractive-element-interactions
    <div
      ref={wrapperRef}
      role="application"
      // eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex
      tabIndex={0}
      aria-label={props.ariaLabel}
      data-plot-id={props.plotId}
      style={{ position: 'relative', width: '100%', height: heightPx, outlineColor: 'var(--ring)' }}
      className="signal-plot focus-visible:outline-2 focus-visible:outline-offset-2"
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerCancel={handlePointerCancel}
      onKeyDown={handleKeyDown}
      onDoubleClick={() => props.onReset?.()}
    >
      {selection && (
        <div
          aria-hidden="true"
          style={{
            position: 'absolute',
            top: 0,
            bottom: 0,
            left: Math.min(selection.x0, selection.x1),
            width: Math.abs(selection.x1 - selection.x0),
            background: 'color-mix(in srgb, var(--primary) 15%, transparent)',
            border: '1px solid var(--primary)',
            pointerEvents: 'none',
          }}
        />
      )}
      {cursor && (
        <div
          aria-hidden="true"
          style={{
            position: 'absolute',
            top: 8,
            left: flipTooltip ? cursor.xPx - 12 : cursor.xPx + 12,
            transform: flipTooltip ? 'translateX(-100%)' : undefined,
            background: 'var(--chart-tooltip)',
            color: 'var(--foreground)',
            boxShadow: 'var(--shadow-popover)',
            borderRadius: 'var(--radius-md, 8px)',
            padding: '4px 8px',
            fontSize: 12,
            lineHeight: 1.4,
            pointerEvents: 'none',
            whiteSpace: 'nowrap',
          }}
        >
          <div>t = {cursor.timeS.toFixed(1)} s</div>
          {cursor.rows.map((row, i) => (
            <div key={i}>
              {row.label} : {formatValue(row.minV)} – {formatValue(row.maxV)}
              {props.units ? ` ${props.units}` : ''}
            </div>
          ))}
        </div>
      )}
      {props.loading && (
        <div
          aria-hidden="true"
          style={{
            position: 'absolute',
            inset: 0,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            background: 'color-mix(in srgb, var(--card) 65%, transparent)',
            color: 'var(--muted-foreground)',
            fontSize: 12,
          }}
        >
          …
        </div>
      )}
    </div>
  )
}
