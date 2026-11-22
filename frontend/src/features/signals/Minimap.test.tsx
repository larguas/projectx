import { fireEvent, render, screen } from '@testing-library/react'
import { act } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { Minimap, clampMinimapWindow, timeToX, xToTime } from './Minimap'
import type { MinimapChannel, MinimapProps } from './Minimap'
import type { SignalChannelSeries, SignalWindow } from './types'

/** Série basse résolution : 21 buckets sur [0, 20] s. */
const TIMES = Array.from({ length: 21 }, (_, i) => i)
const SERIES_A: SignalChannelSeries = {
  channel: 1,
  label: 'ch_01',
  startS: 0,
  endS: 20,
  nPoints: 21,
  times: TIMES,
  min: TIMES.map((t) => -Math.abs(Math.sin(t)) * 4),
  max: TIMES.map((t) => Math.abs(Math.cos(t)) * 6),
}

const CHANNEL_A: MinimapChannel = { label: 'Pectoral droit', color: '#0b6bcb', series: SERIES_A }

const FULL_RANGE: SignalWindow = { startS: 0, endS: 20 }
const WINDOW: SignalWindow = { startS: 5, endS: 15 }

class MockResizeObserver {
  static instances: MockResizeObserver[] = []
  callback: ResizeObserverCallback
  observed: Element | null = null
  disconnected = false

  constructor(callback: ResizeObserverCallback) {
    this.callback = callback
    MockResizeObserver.instances.push(this)
  }

  observe(target: Element): void {
    this.observed = target
  }

  unobserve(): void {}

  disconnect(): void {
    this.disconnected = true
  }
}

function triggerResize(widthPx: number, observer = MockResizeObserver.instances.at(-1)) {
  const entry = { contentRect: { width: widthPx } } as unknown as ResizeObserverEntry
  act(() => {
    observer?.callback([entry], observer as unknown as ResizeObserver)
  })
}

/** jsdom n'a pas de PointerEvent : on dispatche un Event porteur des champs lus. */
function firePointer(
  type: 'pointerdown' | 'pointermove' | 'pointerup',
  target: HTMLElement,
  init: Record<string, unknown>,
): void {
  const event = new Event(type, { bubbles: true, cancelable: true })
  Object.assign(event, init)
  target.dispatchEvent(event)
}

/** Contexte canvas enregistré : chaque appel de méthode est journalisé (nom). */
function makeRecordingCtx() {
  const calls: string[] = []
  const target: Record<string, unknown> = {}
  const ctx = new Proxy(target, {
    get(t, prop) {
      if (typeof prop !== 'string') return undefined
      if (!(prop in t)) {
        t[prop] = () => {
          calls.push(prop)
        }
      }
      return t[prop]
    },
  }) as unknown as CanvasRenderingContext2D
  return { ctx, calls }
}

function renderMinimap(overrides: Partial<MinimapProps> = {}) {
  const onWindowChange = vi.fn()
  const utils = render(
    <Minimap
      channels={[CHANNEL_A]}
      fullRange={FULL_RANGE}
      window={WINDOW}
      onWindowChange={onWindowChange}
      ariaLabel="Aperçu global de la séance"
      {...overrides}
    />,
  )
  return { ...utils, onWindowChange }
}

beforeEach(() => {
  MockResizeObserver.instances.length = 0
  vi.stubGlobal('ResizeObserver', MockResizeObserver)
})

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('fonctions pures pixel↔temps', () => {
  it('timeToX / xToTime sont inverses l’une de l’autre', () => {
    expect(timeToX(0, FULL_RANGE, 400)).toBe(0)
    expect(timeToX(20, FULL_RANGE, 400)).toBe(400)
    expect(timeToX(10, FULL_RANGE, 400)).toBe(200)
    expect(xToTime(200, FULL_RANGE, 400)).toBeCloseTo(10)
    expect(xToTime(timeToX(7.3, FULL_RANGE, 640), FULL_RANGE, 640)).toBeCloseTo(7.3)
  })

  it('clampMinimapWindow : span minimal puis bornes fullRange', () => {
    // Span < 0,1 s → élargi autour du centre (center = 5,01).
    expect(clampMinimapWindow({ startS: 5, endS: 5.02 }, FULL_RANGE)).toEqual({
      startS: 4.96,
      endS: 5.06,
    })
    // Débordement à gauche → translation.
    expect(clampMinimapWindow({ startS: -3, endS: 7 }, FULL_RANGE)).toEqual({ startS: 0, endS: 10 })
    // Débordement à droite → translation.
    expect(clampMinimapWindow({ startS: 15, endS: 25 }, FULL_RANGE)).toEqual({
      startS: 10,
      endS: 20,
    })
    // Span ≥ fullRange → toute la séance.
    expect(clampMinimapWindow({ startS: 2, endS: 30 }, FULL_RANGE)).toEqual(FULL_RANGE)
    // Déjà valide → inchangé.
    expect(clampMinimapWindow(WINDOW, FULL_RANGE)).toEqual(WINDOW)
  })
})

describe('montage / démontage', () => {
  it('wrapper accessible (role application, aria-label, tabbable, testid) et observer déconnecté au démontage', () => {
    const { unmount } = renderMinimap()
    const minimap = screen.getByTestId('signals-minimap')
    expect(minimap.getAttribute('role')).toBe('application')
    expect(minimap.getAttribute('aria-label')).toBe('Aperçu global de la séance')
    expect(minimap.tabIndex).toBe(0)
    expect(minimap.querySelector('canvas')).toBeTruthy()

    const observer = MockResizeObserver.instances.at(-1)
    expect(observer?.observed).toBe(minimap)
    unmount()
    expect(observer?.disconnected).toBe(true)
  })
})

describe('redessin (uniquement quand les props changent)', () => {
  it('redessine au changement de fenêtre, pas à re-rendu identique (mêmes références)', () => {
    const { ctx, calls } = makeRecordingCtx()
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(() => ctx)

    const { rerender } = renderMinimap()
    triggerResize(400) // largeur connue → premier dessin
    expect(calls.filter((c) => c === 'clearRect')).toHaveLength(1)

    // Fenêtre changée → redessin. Les props sont capturées une fois : les
    // re-rendus suivants réutilisent exactement les mêmes références.
    const baseProps: MinimapProps = {
      channels: [CHANNEL_A],
      fullRange: FULL_RANGE,
      window: { startS: 3, endS: 13 },
      onWindowChange: () => {},
      ariaLabel: 'Aperçu',
    }
    rerender(<Minimap {...baseProps} />)
    expect(calls.filter((c) => c === 'clearRect')).toHaveLength(2)

    // Re-rendu identique (mêmes références de props) → pas de redessin.
    rerender(<Minimap {...baseProps} />)
    expect(calls.filter((c) => c === 'clearRect')).toHaveLength(2)

    // Canaux changés → redessin.
    const channelB: MinimapChannel = { ...CHANNEL_A, color: '#d97706' }
    rerender(<Minimap {...baseProps} channels={[channelB]} />)
    expect(calls.filter((c) => c === 'clearRect')).toHaveLength(3)
  })
})

describe('gestes pointeur (fullRange [0,20], largeur 400 px → 20 px/s)', () => {
  it('glisser à l’intérieur de la sélection → pan clampé à fullRange', () => {
    const { onWindowChange } = renderMinimap()
    const minimap = screen.getByTestId('signals-minimap')
    triggerResize(400)

    // Fenêtre [5,15] → x0=100, x1=300. Le contenu suit le pointeur : glisser de
    // 200 à 350 donne dt = 10 − 17.5 = −7.5 s → [−2.5, 7.5], clampé à fullRange
    // en conservant le span (10 s) → [0, 10].
    firePointer('pointerdown', minimap, { button: 0, clientX: 200, pointerId: 1 })
    firePointer('pointermove', minimap, { clientX: 350, pointerId: 1 })
    firePointer('pointerup', minimap, { clientX: 350, pointerId: 1 })

    expect(onWindowChange).toHaveBeenLastCalledWith({ startS: 0, endS: 10 })
  })

  it('poignée gauche (±6 px) → redimensionnement, span minimal 0,1 s', () => {
    const { onWindowChange } = renderMinimap()
    const minimap = screen.getByTestId('signals-minimap')
    triggerResize(400)

    // x0 = 100 ; prise à 98 (dans la zone ±6 px).
    firePointer('pointerdown', minimap, { button: 0, clientX: 98, pointerId: 1 })
    firePointer('pointermove', minimap, { clientX: 200, pointerId: 1 }) // t = 10 s
    firePointer('pointerup', minimap, { clientX: 200, pointerId: 1 })
    expect(onWindowChange).toHaveBeenLastCalledWith({ startS: 10, endS: 15 })

    // Rapprocher la poignée au-delà du span minimal → clamp à 0,1 s.
    onWindowChange.mockClear()
    firePointer('pointerdown', minimap, { button: 0, clientX: 98, pointerId: 2 })
    firePointer('pointermove', minimap, { clientX: 300, pointerId: 2 }) // t = 15 s ≥ 15 − 0,1
    firePointer('pointerup', minimap, { clientX: 300, pointerId: 2 })
    expect(onWindowChange).toHaveBeenLastCalledWith({ startS: 14.9, endS: 15 })
  })

  it('poignée droite → redimensionnement de la borne haute', () => {
    const { onWindowChange } = renderMinimap()
    const minimap = screen.getByTestId('signals-minimap')
    triggerResize(400)

    // x1 = 300 ; prise à 302.
    firePointer('pointerdown', minimap, { button: 0, clientX: 302, pointerId: 1 })
    firePointer('pointermove', minimap, { clientX: 100, pointerId: 1 }) // t = 5 s → clamp ≥ start + 0,1
    firePointer('pointerup', minimap, { clientX: 100, pointerId: 1 })
    expect(onWindowChange).toHaveBeenLastCalledWith({ startS: 5, endS: 5.1 })
  })

  it('clic hors sélection → recentrage (même span) sur le point cliqué', () => {
    const { onWindowChange } = renderMinimap()
    const minimap = screen.getByTestId('signals-minimap')
    triggerResize(400)

    // Clic à x=380 → t = 19 ; span 10 → [14, 24] → clamp [10, 20].
    firePointer('pointerdown', minimap, { button: 0, clientX: 380, pointerId: 1 })

    expect(onWindowChange).toHaveBeenCalledTimes(1)
    expect(onWindowChange).toHaveBeenCalledWith({ startS: 10, endS: 20 })
  })
})

describe('clavier', () => {
  it('→ / ← pan de 10 % du span (clampé)', () => {
    const { onWindowChange } = renderMinimap()
    const minimap = screen.getByTestId('signals-minimap')
    triggerResize(400)

    // Span 10 → pas 1 s. [5,15] → [6,16].
    fireEvent.keyDown(minimap, { key: 'ArrowRight' })
    expect(onWindowChange).toHaveBeenLastCalledWith({ startS: 6, endS: 16 })

    onWindowChange.mockClear()
    fireEvent.keyDown(minimap, { key: 'ArrowLeft' })
    // Le parent n’a pas mis à jour la prop : départ [5,15] → [4,14].
    expect(onWindowChange).toHaveBeenLastCalledWith({ startS: 4, endS: 14 })
  })

  it('+ / − zoom centré sur le centre de la fenêtre', () => {
    const { onWindowChange } = renderMinimap()
    const minimap = screen.getByTestId('signals-minimap')
    triggerResize(400)

    fireEvent.keyDown(minimap, { key: '+' })
    // Span 10 → 8 centré sur 10 : [6, 14].
    expect(onWindowChange).toHaveBeenLastCalledWith({ startS: 6, endS: 14 })

    onWindowChange.mockClear()
    fireEvent.keyDown(minimap, { key: '-' })
    // Span 10 → 12.5 centré sur 10 : [3.75, 16.25].
    expect(onWindowChange).toHaveBeenLastCalledWith({ startS: 3.75, endS: 16.25 })
  })

  it('Home / End → début / fin (même span) ; Échap → toute la séance', () => {
    const { onWindowChange } = renderMinimap()
    const minimap = screen.getByTestId('signals-minimap')
    triggerResize(400)

    fireEvent.keyDown(minimap, { key: 'Home' })
    expect(onWindowChange).toHaveBeenLastCalledWith({ startS: 0, endS: 10 })

    onWindowChange.mockClear()
    fireEvent.keyDown(minimap, { key: 'End' })
    expect(onWindowChange).toHaveBeenLastCalledWith({ startS: 10, endS: 20 })

    onWindowChange.mockClear()
    const event = new KeyboardEvent('keydown', { key: 'Escape', cancelable: true, bubbles: true })
    minimap.dispatchEvent(event)
    expect(onWindowChange).toHaveBeenLastCalledWith(FULL_RANGE)
    expect(event.defaultPrevented).toBe(true)
  })
})
