/**
 * F12 — Minimap : aperçu global de toute la séance sous les panneaux
 * principaux (brief C). Canvas 2D simple, PAS uPlot.
 *
 * Dessin : enveloppes min/max de chaque canal visible, normalisées sur leur
 * propre amplitude (tous lisibles à la fois), grille temporelle discrète,
 * fenêtre courante en rectangle net avec l'extérieur voilé (~50 %).
 *
 * Gestes : glisser à l'intérieur de la sélection = pan (clampé à `fullRange`) ;
 * poignées bords gauche/droite (±6 px) = redimensionner (span minimal 0,1 s) ;
 * clic hors sélection = recentrer la fenêtre (même span) sur le point cliqué.
 * Clavier : ←/→ pan de 10 % du span, +/− zoom centré sur le centre, Home/End
 * début/fin (même span), Échap toute la séance.
 *
 * Redessin uniquement quand les props changent (deps précises) ; largeur via
 * ResizeObserver. Pas de chaîne i18n : le libellé localisé arrive par
 * `ariaLabel`.
 */
import { useCallback, useEffect, useRef, useState } from 'react'
import type { KeyboardEvent as ReactKeyboardEvent, PointerEvent as ReactPointerEvent } from 'react'

import { useChartTheme, withAlpha } from '../../lib/chart-theme'
import type { ChartTheme } from '../../lib/chart-theme'
import type { SignalChannelSeries, SignalWindow } from './types'

export interface MinimapChannel {
  /** Libellé localisé (traçabilité ; le canvas ne dessine pas de texte). */
  label: string
  /** Couleur résolue (token `--chart-N` lu par l'appelant). */
  color: string
  /** Série basse résolution de TOUTE la séance. */
  series: SignalChannelSeries
}

export interface MinimapProps {
  channels: readonly MinimapChannel[]
  /** Étendue totale de la séance (secondes). */
  fullRange: SignalWindow
  /** Fenêtre courante (seconde) — le rectangle affiché. */
  window: SignalWindow
  onWindowChange: (window: SignalWindow) => void
  ariaLabel: string
}

const HEIGHT_PX = 64
/** Zone de prise des poignées de redimensionnement (px). */
const HANDLE_HIT_PX = 6
/** Span minimal après redimensionnement/zoom (secondes). */
const MIN_SPAN_S = 0.1
/** Marge verticale des enveloppes (px). */
const PAD_PX = 6
/** Pas de zoom clavier / molette équivalent. */
const ZOOM_FACTOR = 1.25

/** Secondes → pixels (linéaire sur `fullRange`). Pures : testables sans DOM. */
export function timeToX(t: number, fullRange: SignalWindow, widthPx: number): number {
  const span = fullRange.endS - fullRange.startS
  if (!(span > 0) || !(widthPx > 0)) return 0
  return ((t - fullRange.startS) / span) * widthPx
}

/** Pixels → secondes (inverse de `timeToX`). */
export function xToTime(x: number, fullRange: SignalWindow, widthPx: number): number {
  const span = fullRange.endS - fullRange.startS
  if (!(span > 0) || !(widthPx > 0)) return fullRange.startS
  return fullRange.startS + (x / widthPx) * span
}

/**
 * Clampe une fenêtre du minimap : span ≥ MIN_SPAN_S, puis dans `fullRange`.
 * Pures : testables sans DOM.
 */
export function clampMinimapWindow(window: SignalWindow, fullRange: SignalWindow): SignalWindow {
  const fullSpan = fullRange.endS - fullRange.startS
  if (!(fullSpan > 0)) return { startS: fullRange.startS, endS: fullRange.endS }
  let startS = window.startS
  let endS = window.endS
  if (endS - startS < MIN_SPAN_S) {
    const center = (startS + endS) / 2
    startS = center - MIN_SPAN_S / 2
    endS = center + MIN_SPAN_S / 2
  }
  if (endS - startS >= fullSpan) return { startS: fullRange.startS, endS: fullRange.endS }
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
  return { startS, endS }
}

/** Pas « rond » de la grille : ≤ ~8 traits sur toute l'étendue. */
function gridStepS(fullSpanS: number): number {
  const steps = [1, 2, 5, 10, 30, 60, 120, 300, 600, 900, 1800, 3600]
  for (const step of steps) {
    if (fullSpanS / step <= 8) return step
  }
  return steps[steps.length - 1]
}

/** Dessin complet du minimap (appelé uniquement quand les props changent). */
function drawMinimap(
  ctx: CanvasRenderingContext2D,
  widthPx: number,
  theme: ChartTheme,
  channels: readonly MinimapChannel[],
  fullRange: SignalWindow,
  window: SignalWindow,
): void {
  const height = HEIGHT_PX
  ctx.clearRect(0, 0, widthPx, height)
  if (widthPx <= 0) return

  // Grille temporelle discrète.
  const step = gridStepS(fullRange.endS - fullRange.startS)
  const first = Math.ceil(fullRange.startS / step) * step
  ctx.strokeStyle = theme.grid
  ctx.lineWidth = 1
  for (let t = first; t <= fullRange.endS; t += step) {
    const x = Math.round(timeToX(t, fullRange, widthPx)) + 0.5
    ctx.beginPath()
    ctx.moveTo(x, 0)
    ctx.lineTo(x, height)
    ctx.stroke()
  }

  // Enveloppes par canal, normalisées sur leur propre amplitude.
  for (const ch of channels) {
    const s = ch.series
    if (s.times.length === 0) continue
    let lo = Infinity
    let hi = -Infinity
    for (let i = 0; i < s.min.length; i++) {
      if (s.min[i] < lo) lo = s.min[i]
      if (s.max[i] > hi) hi = s.max[i]
    }
    const amp = hi - lo
    const yFor = (v: number): number =>
      amp > 0 ? PAD_PX + (1 - (v - lo) / amp) * (height - 2 * PAD_PX) : height / 2
    // Chemin fermé max croissant puis min décroissant.
    ctx.beginPath()
    for (let i = 0; i < s.times.length; i++) {
      const x = timeToX(s.times[i], fullRange, widthPx)
      if (i === 0) ctx.moveTo(x, yFor(s.max[i]))
      else ctx.lineTo(x, yFor(s.max[i]))
    }
    for (let i = s.times.length - 1; i >= 0; i--) {
      ctx.lineTo(timeToX(s.times[i], fullRange, widthPx), yFor(s.min[i]))
    }
    ctx.closePath()
    ctx.fillStyle = withAlpha(ch.color, 0.18)
    ctx.fill()
    // Ligne max (trait plein couleur du canal).
    ctx.beginPath()
    for (let i = 0; i < s.times.length; i++) {
      const x = timeToX(s.times[i], fullRange, widthPx)
      if (i === 0) ctx.moveTo(x, yFor(s.max[i]))
      else ctx.lineTo(x, yFor(s.max[i]))
    }
    ctx.strokeStyle = ch.color
    ctx.stroke()
  }

  // Sélection : l'extérieur est voilé, le rectangle courant est net.
  const x0 = timeToX(window.startS, fullRange, widthPx)
  const x1 = timeToX(window.endS, fullRange, widthPx)
  const veil = withAlpha(theme.card, 0.55)
  if (x0 > 0) {
    ctx.fillStyle = veil
    ctx.fillRect(0, 0, x0, height)
  }
  if (x1 < widthPx) {
    ctx.fillStyle = veil
    ctx.fillRect(x1, 0, widthPx - x1, height)
  }
  ctx.strokeStyle = theme.foreground
  ctx.strokeRect(Math.round(x0) + 0.5, 0.5, Math.max(1, Math.round(x1 - x0)) - 1, height - 1)
  // Poignées bords gauche/droite.
  ctx.fillStyle = theme.foreground
  for (const x of [x0, x1]) {
    const hx = Math.min(Math.max(x - 2, 0), widthPx - 4)
    ctx.fillRect(hx, 0, 4, height)
  }
}

interface DragState {
  pointerId: number
  mode: 'pan' | 'resize-left' | 'resize-right'
  /** Abscisse initiale (px, relative au wrapper). */
  startX: number
  startWindow: SignalWindow
}

export function Minimap(props: MinimapProps) {
  const theme = useChartTheme()
  const wrapperRef = useRef<HTMLDivElement>(null)
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const [widthPx, setWidthPx] = useState(0)
  const propsRef = useRef(props)
  propsRef.current = props
  const dragRef = useRef<DragState | null>(null)

  // Largeur : ResizeObserver sur le wrapper.
  useEffect(() => {
    const wrapper = wrapperRef.current
    if (!wrapper) return
    const observer = new ResizeObserver((entries) => {
      for (const entry of entries) {
        const w = Math.round(entry.contentRect.width)
        if (w > 0) setWidthPx(w)
      }
    })
    observer.observe(wrapper)
    return () => observer.disconnect()
  }, [])

  // Redessin UNIQUEMENT quand les props changent (pas de rendu inutile).
  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas || widthPx <= 0) return
    const dpr = window.devicePixelRatio || 1
    canvas.width = Math.round(widthPx * dpr)
    canvas.height = Math.round(HEIGHT_PX * dpr)
    const ctx = canvas.getContext('2d')
    if (!ctx) return // jsdom : pas de contexte 2D.
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    drawMinimap(ctx, widthPx, theme, props.channels, props.fullRange, props.window)
  }, [widthPx, theme, props.channels, props.fullRange, props.window])

  /** clientX → abscisse relative au wrapper. */
  const toPlotX = useCallback((clientX: number): number => {
    const wrapper = wrapperRef.current
    if (!wrapper) return clientX
    return clientX - wrapper.getBoundingClientRect().left
  }, [])

  const handlePointerDown = useCallback(
    (event: ReactPointerEvent<HTMLDivElement>) => {
      if (event.button !== 0 || !(widthPx > 0)) return
      const p = propsRef.current
      const x = toPlotX(event.clientX)
      const x0 = timeToX(p.window.startS, p.fullRange, widthPx)
      const x1 = timeToX(p.window.endS, p.fullRange, widthPx)
      let mode: DragState['mode'] | null = null
      if (Math.abs(x - x0) <= HANDLE_HIT_PX) mode = 'resize-left'
      else if (Math.abs(x - x1) <= HANDLE_HIT_PX) mode = 'resize-right'
      else if (x > x0 && x < x1) mode = 'pan'
      if (mode) {
        dragRef.current = { pointerId: event.pointerId, mode, startX: x, startWindow: p.window }
        try {
          event.currentTarget.setPointerCapture(event.pointerId)
        } catch {
          // jsdom sans implémentation : le drag reste fonctionnel sans capture.
        }
      } else {
        // Clic hors sélection : recentrage (même span) sur le point cliqué.
        const centerS = xToTime(x, p.fullRange, widthPx)
        const span = p.window.endS - p.window.startS
        p.onWindowChange(
          clampMinimapWindow({ startS: centerS - span / 2, endS: centerS + span / 2 }, p.fullRange),
        )
      }
    },
    [widthPx, toPlotX],
  )

  const handlePointerMove = useCallback(
    (event: ReactPointerEvent<HTMLDivElement>) => {
      const drag = dragRef.current
      if (!drag || event.pointerId !== drag.pointerId || !(widthPx > 0)) return
      const p = propsRef.current
      const x = toPlotX(event.clientX)
      if (drag.mode === 'pan') {
        // Le contenu suit le pointeur : dt signé via posToVal.
        const dt = xToTime(drag.startX, p.fullRange, widthPx) - xToTime(x, p.fullRange, widthPx)
        p.onWindowChange(
          clampMinimapWindow(
            { startS: drag.startWindow.startS + dt, endS: drag.startWindow.endS + dt },
            p.fullRange,
          ),
        )
      } else if (drag.mode === 'resize-left') {
        const t = xToTime(x, p.fullRange, widthPx)
        const startS = Math.min(Math.max(t, p.fullRange.startS), drag.startWindow.endS - MIN_SPAN_S)
        p.onWindowChange({ startS, endS: drag.startWindow.endS })
      } else {
        const t = xToTime(x, p.fullRange, widthPx)
        const endS = Math.max(Math.min(t, p.fullRange.endS), drag.startWindow.startS + MIN_SPAN_S)
        p.onWindowChange({ startS: drag.startWindow.startS, endS })
      }
    },
    [widthPx, toPlotX],
  )

  const handlePointerUp = useCallback((event: ReactPointerEvent<HTMLDivElement>) => {
    if (dragRef.current?.pointerId !== event.pointerId) return
    dragRef.current = null
    try {
      event.currentTarget.releasePointerCapture(event.pointerId)
    } catch {
      // déjà relâchée (ou non capturée sous jsdom).
    }
  }, [])

  const handleKeyDown = useCallback((event: ReactKeyboardEvent<HTMLDivElement>) => {
    const p = propsRef.current
    const span = p.window.endS - p.window.startS
    const fullSpan = p.fullRange.endS - p.fullRange.startS
    if (!(span > 0) || !(fullSpan > 0)) return
    const center = (p.window.startS + p.window.endS) / 2

    switch (event.key) {
      case 'ArrowLeft':
        event.preventDefault()
        p.onWindowChange(
          clampMinimapWindow(
            { startS: p.window.startS - span * 0.1, endS: p.window.endS - span * 0.1 },
            p.fullRange,
          ),
        )
        break
      case 'ArrowRight':
        event.preventDefault()
        p.onWindowChange(
          clampMinimapWindow(
            { startS: p.window.startS + span * 0.1, endS: p.window.endS + span * 0.1 },
            p.fullRange,
          ),
        )
        break
      case '+':
      case '=':
        event.preventDefault()
        {
          const newSpan = Math.max(MIN_SPAN_S, span / ZOOM_FACTOR)
          p.onWindowChange(
            clampMinimapWindow(
              { startS: center - newSpan / 2, endS: center + newSpan / 2 },
              p.fullRange,
            ),
          )
        }
        break
      case '-':
      case '_':
        event.preventDefault()
        {
          const newSpan = Math.min(fullSpan, span * ZOOM_FACTOR)
          p.onWindowChange(
            clampMinimapWindow(
              { startS: center - newSpan / 2, endS: center + newSpan / 2 },
              p.fullRange,
            ),
          )
        }
        break
      case 'Home':
        event.preventDefault()
        p.onWindowChange(
          clampMinimapWindow(
            { startS: p.fullRange.startS, endS: p.fullRange.startS + span },
            p.fullRange,
          ),
        )
        break
      case 'End':
        event.preventDefault()
        p.onWindowChange(
          clampMinimapWindow(
            { startS: p.fullRange.endS - span, endS: p.fullRange.endS },
            p.fullRange,
          ),
        )
        break
      case 'Escape':
        event.preventDefault()
        p.onWindowChange({ startS: p.fullRange.startS, endS: p.fullRange.endS })
        break
    }
  }, [])

  return (
    // Widget canvas : pointeur + clavier sur le conteneur (rôle « application »,
    // pattern ARIA APG) ; jsx-a11y ne reconnaît pas ce rôle comme interactif.
    // eslint-disable-next-line jsx-a11y/no-noninteractive-element-interactions
    <div
      ref={wrapperRef}
      data-testid="signals-minimap"
      role="application"
      // eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex
      tabIndex={0}
      aria-label={props.ariaLabel}
      className="signal-minimap focus-visible:outline-2 focus-visible:outline-offset-2"
      style={{
        position: 'relative',
        width: '100%',
        height: HEIGHT_PX,
        outlineColor: 'var(--ring)',
      }}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerCancel={handlePointerUp}
      onKeyDown={handleKeyDown}
    >
      <canvas
        ref={canvasRef}
        style={{ position: 'absolute', inset: 0, width: '100%', height: HEIGHT_PX }}
      />
    </div>
  )
}
