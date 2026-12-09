import { useCallback, useEffect, useRef } from 'react'
import { useTranslation } from 'react-i18next'

/** Hauteur par défaut d'un panneau de signal (px) — augmentée pour la lisibilité. */
export const DEFAULT_HEIGHT_PX = 240
/** Hauteur minimale d'un panneau de signal (px). */
export const PLOT_MIN_HEIGHT_PX = 120
/** Hauteur maximale d'un panneau de signal (px). */
export const PLOT_MAX_HEIGHT_PX = 720
/** Pas des flèches clavier (px). */
const KEYBOARD_STEP_PX = 32
/** Clé localStorage de la préférence de hauteur (préférence d'interface). */
const STORAGE_KEY = 'signals.plot-height'

/** Bornage arrondi d'une hauteur de panneau. */
export function clampPlotHeight(height: number): number {
  return Math.min(PLOT_MAX_HEIGHT_PX, Math.max(PLOT_MIN_HEIGHT_PX, Math.round(height)))
}

/** Hauteur mémorisée (préférence d'interface) ou défaut ; tolérant aux erreurs. */
export function readStoredPlotHeight(): number {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY)
    if (raw === null) return DEFAULT_HEIGHT_PX
    const parsed = Number(raw)
    return Number.isFinite(parsed) ? clampPlotHeight(parsed) : DEFAULT_HEIGHT_PX
  } catch {
    return DEFAULT_HEIGHT_PX
  }
}

function storePlotHeight(height: number): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, String(clampPlotHeight(height)))
  } catch {
    // Navigation privée : la hauteur reste celle de la session en cours.
  }
}

interface PlotResizerProps {
  /** Hauteur courante du panneau (px), partagée par tous les panneaux. */
  heightPx: number
  /** Nouvelle hauteur (bornée) — appelée à chaque changement pendant le glisser. */
  onHeightChange: (height: number) => void
}

/**
 * Poignée de redimensionnement sous un panneau de signal (F12) : glisser à la
 * souris ou au tactile, ou flèches ↑/↓ (Home/End) au clavier. La hauteur est
 * partagée par tous les panneaux de signaux et mémorisée (localStorage).
 */
export function PlotResizer({ heightPx, onHeightChange }: PlotResizerProps) {
  const { t } = useTranslation()
  const dragRef = useRef<{ pointerId: number; startClientY: number; startHeight: number } | null>(
    null,
  )
  const heightRef = useRef(heightPx)

  useEffect(() => {
    heightRef.current = heightPx
  }, [heightPx])

  const handlePointerDown = useCallback(
    (event: React.PointerEvent<HTMLDivElement>) => {
      if (event.button !== 0) return
      event.preventDefault()
      dragRef.current = {
        pointerId: event.pointerId,
        startClientY: event.clientY,
        startHeight: heightPx,
      }
      try {
        event.currentTarget.setPointerCapture(event.pointerId)
      } catch {
        // jsdom sans implémentation : le drag reste fonctionnel sans capture.
      }
    },
    [heightPx],
  )

  const handlePointerMove = useCallback(
    (event: React.PointerEvent<HTMLDivElement>) => {
      const drag = dragRef.current
      if (!drag || event.pointerId !== drag.pointerId) return
      onHeightChange(clampPlotHeight(drag.startHeight + (event.clientY - drag.startClientY)))
    },
    [onHeightChange],
  )

  const handlePointerEnd = useCallback((event: React.PointerEvent<HTMLDivElement>) => {
    if (dragRef.current?.pointerId !== event.pointerId) return
    dragRef.current = null
    try {
      event.currentTarget.releasePointerCapture(event.pointerId)
    } catch {
      // déjà relâchée (ou non capturée sous jsdom).
    }
    storePlotHeight(heightRef.current)
  }, [])

  const handleKeyDown = useCallback(
    (event: React.KeyboardEvent<HTMLDivElement>) => {
      let next: number | null = null
      if (event.key === 'ArrowUp' || event.key === 'ArrowLeft') next = heightPx - KEYBOARD_STEP_PX
      else if (event.key === 'ArrowDown' || event.key === 'ArrowRight')
        next = heightPx + KEYBOARD_STEP_PX
      else if (event.key === 'Home') next = PLOT_MIN_HEIGHT_PX
      else if (event.key === 'End') next = PLOT_MAX_HEIGHT_PX
      if (next === null) return
      event.preventDefault()
      const clamped = clampPlotHeight(next)
      onHeightChange(clamped)
      storePlotHeight(clamped)
    },
    [heightPx, onHeightChange],
  )

  return (
    <div
      role="slider"
      aria-orientation="horizontal"
      aria-label={t('signals.resize.ariaLabel')}
      aria-valuenow={heightPx}
      aria-valuemin={PLOT_MIN_HEIGHT_PX}
      aria-valuemax={PLOT_MAX_HEIGHT_PX}
      tabIndex={0}
      data-testid="signals-plot-resizer"
      className="group mx-auto -my-0.5 flex h-5 w-full cursor-ns-resize touch-none items-center justify-center rounded-xs focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerEnd}
      onPointerCancel={handlePointerEnd}
      onKeyDown={handleKeyDown}
    >
      <span
        aria-hidden
        className="h-1 w-12 rounded-full bg-border transition-colors group-hover:bg-muted-foreground"
      />
    </div>
  )
}
