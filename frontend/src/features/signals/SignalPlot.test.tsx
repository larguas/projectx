import { fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, useEffect } from 'react'

import uPlot from 'uplot'
import type { AlignedData as UPlotAlignedData, Options as UPlotOptions } from 'uplot'

import { ThemeProvider, useTheme } from '@/components/theme/ThemeProvider'
import type { ThemePreference } from '@/components/theme/ThemeProvider'

import { SignalPlot } from './SignalPlot'
import type { SignalPlotProps } from './SignalPlot'
import type { SignalChannelSeries, SignalOverlayChannel } from './types'

/** Largeur de tracé (px) du fake : posToVal/valToPos linéaires sur 0..PLOT_W. */
const PLOT_W = vi.hoisted(() => 400)

interface FakeCall {
  method: string
  args: unknown[]
}

/**
 * Fake d'uPlot (jsdom n'a pas de canvas 2D) : journalise les appels et
 * implémente posToVal/valToPos linéaires. Crée un canvas dans le target pour
 * vérifier le marquage `id` / `data-signal-plot-canvas`.
 */
vi.mock('uplot', () => {
  class FakeUPlot {
    static instances: Array<InstanceType<typeof FakeUPlot>> = []
    static pxRatio = 1

    opts: UPlotOptions
    data: UPlotAlignedData
    destroyed = false
    calls: FakeCall[] = []
    scales = { x: { min: undefined as number | undefined, max: undefined as number | undefined } }
    cursor = { left: -10, top: -10 }
    root: HTMLElement

    constructor(opts: UPlotOptions, data: UPlotAlignedData, target: HTMLElement) {
      this.opts = opts
      this.data = data
      this.root = target
      target.appendChild(document.createElement('canvas'))
      // `range` est une fonction dans le composant (uPlot la rappelle à chaque
      // setScale) : le fake l'évalue une fois au montage, comme uPlot à l'init.
      const xRange = opts.scales?.x?.range
      let range: [number | null, number | null] | undefined
      if (typeof xRange === 'function') {
        range = xRange(this as unknown as uPlot, 0, 1, 'x')
      } else if (Array.isArray(xRange)) {
        range = xRange
      }
      if (range) {
        this.scales.x.min = range[0] ?? undefined
        this.scales.x.max = range[1] ?? undefined
      }
      FakeUPlot.instances.push(this)
    }

    destroy(): void {
      this.destroyed = true
      this.calls.push({ method: 'destroy', args: [] })
    }

    setData(data: UPlotAlignedData, resetScales?: boolean): void {
      this.data = data
      this.calls.push({ method: 'setData', args: [data, resetScales] })
    }

    setScale(key: string, limits: { min: number; max: number }): void {
      if (key === 'x') {
        this.scales.x.min = limits.min
        this.scales.x.max = limits.max
      }
      this.calls.push({ method: 'setScale', args: [key, limits] })
    }

    setSize(opts: { width: number; height: number }): void {
      this.calls.push({ method: 'setSize', args: [opts] })
    }

    setCursor(opts: { left: number; top: number }, fireHook?: boolean): void {
      this.cursor = { ...opts }
      this.calls.push({ method: 'setCursor', args: [opts, fireHook] })
      // uPlot 1.6.x : le hook `setCursor` feu tant que `_fire !== false`,
      // y compris quand le curseur est masqué (left = -10 au survol sortant).
      if (fireHook !== false) {
        for (const hook of this.opts.hooks?.setCursor ?? []) {
          if (typeof hook === 'function') hook(this as unknown as uPlot)
        }
      }
    }

    posToVal(x: number): number {
      const min = this.scales.x.min ?? 0
      const max = this.scales.x.max ?? 1
      return min + (x / PLOT_W) * (max - min)
    }

    valToPos(value: number): number {
      const min = this.scales.x.min ?? 0
      const max = this.scales.x.max ?? 1
      return ((value - min) / (max - min)) * PLOT_W
    }
  }
  return { default: FakeUPlot }
})

interface FakeInstance {
  opts: UPlotOptions
  data: UPlotAlignedData
  destroyed: boolean
  calls: FakeCall[]
  scales: { x: { min: number | undefined; max: number | undefined } }
  cursor: { left: number; top: number }
  root: HTMLElement
  posToVal(x: number): number
  valToPos(value: number): number
  setCursor(opts: { left: number; top: number }, fireHook?: boolean): void
}

const fakeCtor = uPlot as unknown as { instances: FakeInstance[] }

function lastInstance(): FakeInstance {
  return fakeCtor.instances[fakeCtor.instances.length - 1]
}

/**
 * jsdom n'a pas de `PointerEvent` : le fireEvent de RTL crée alors un Event
 * générique qui ÉCARTE l'init (button, clientX, pointerId…). On dispatche un
 * Event porteur de ces champs, lus par les handlers React.
 */
function firePointer(
  type: 'pointerdown' | 'pointermove' | 'pointerup',
  target: HTMLElement,
  init: Record<string, unknown>,
): void {
  const event = new Event(type, { bubbles: true, cancelable: true })
  Object.assign(event, init)
  act(() => {
    target.dispatchEvent(event)
  })
}

/** Série de référence : 11 buckets, t = 0..10 s. */
const TIMES = Array.from({ length: 11 }, (_, i) => i)
const SERIES_A: SignalChannelSeries = {
  channel: 1,
  label: 'ch_01',
  startS: 0,
  endS: 10,
  nPoints: 11,
  times: TIMES,
  min: TIMES.map((t) => -(t + 1) * 1.5),
  max: TIMES.map((t) => (t + 1) * 2),
}
const SERIES_B: SignalChannelSeries = {
  ...SERIES_A,
  channel: 2,
  label: 'ch_02',
  min: TIMES.map((t) => t),
  max: TIMES.map((t) => t + 1),
}

const OVERLAY_A: SignalOverlayChannel = {
  id: 'a',
  label: 'Pectoral droit',
  color: '#0b6bcb',
  series: SERIES_A,
}
const OVERLAY_B: SignalOverlayChannel = {
  id: 'b',
  label: 'Pectoral gauche',
  color: '#d97706',
  series: SERIES_B,
}

let setThemeRef: ((preference: ThemePreference) => void) | null = null

function ThemeSwitcher() {
  const { setTheme } = useTheme()
  useEffect(() => {
    setThemeRef = setTheme
  }, [setTheme])
  return null
}

const BASE_PROPS: SignalPlotProps = {
  plotId: 'p1',
  label: 'Biceps G',
  color: '#0b6bcb',
  series: SERIES_A,
  window: { startS: 0, endS: 10 },
  ariaLabel: 'Signal biceps gauche',
}

function renderPlot(overrides: Partial<SignalPlotProps> = {}) {
  const utils = render(
    <ThemeProvider>
      <ThemeSwitcher />
      <SignalPlot {...BASE_PROPS} {...overrides} />
    </ThemeProvider>,
  )
  const wrapper =
    utils.container.querySelector<HTMLDivElement>('[data-plot-id="p1"]') ??
    utils.container.querySelector<HTMLDivElement>('[data-plot-id]')
  if (!wrapper) throw new Error('wrapper SignalPlot introuvable')
  return { ...utils, wrapper }
}

beforeEach(() => {
  fakeCtor.instances.length = 0
  setThemeRef = null
})

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('cycle de vie', () => {
  it('crée une instance au montage avec données et axes attendus, la détruit au démontage', () => {
    const { unmount } = renderPlot()

    expect(fakeCtor.instances).toHaveLength(1)
    const inst = lastInstance()
    // Données : [times, max, min] (série 0 = axe x).
    expect(inst.data).toEqual([SERIES_A.times, SERIES_A.max, SERIES_A.min])
    // Série max : trait plein couleur du canal ; série min : même couleur à 45 %.
    expect(inst.opts.series?.[1]).toMatchObject({ label: 'Biceps G', stroke: '#0b6bcb' })
    expect(inst.opts.series?.[2]?.stroke).toBe('rgba(11, 107, 203, 0.45)')
    // Axes : x en m:ss, y à gauche avec l'unité dans le label.
    const xValues = inst.opts.axes?.[0]?.values
    expect(typeof xValues).toBe('function')
    if (typeof xValues === 'function') {
      expect(xValues(null as unknown as uPlot, [65], 0, 400, 1)).toEqual(['1:05'])
    }
    expect(inst.opts.axes?.[1]).toMatchObject({ scale: 'y', side: 3 })
    // Légende uPlot désactivée (chevauchement + redondance avec l'en-tête).
    expect(inst.opts.legend).toMatchObject({ show: false })
    // Curseur : drag natif désactivé sur les deux axes (pointerevents gérés ici).
    expect(inst.opts.cursor?.drag).toEqual({ x: false, y: false })
    // Le canvas porte l'id stable + le marqueur d'export.
    const canvas = inst.root.querySelector('canvas')
    expect(canvas?.id).toBe('p1')
    expect(canvas?.getAttribute('data-signal-plot-canvas')).toBe('')

    unmount()
    expect(inst.destroyed).toBe(true)
  })

  it('expose le wrapper accessible (role application, aria-label, tabbable)', () => {
    const { wrapper } = renderPlot()
    expect(wrapper.getAttribute('role')).toBe('application')
    expect(wrapper.getAttribute('aria-label')).toBe('Signal biceps gauche')
    expect(wrapper.tabIndex).toBe(0)
  })

  it('marque data-empty sans série, et l’enlève avec des données', () => {
    const { wrapper, rerender } = renderPlot({ series: null })
    expect(wrapper.getAttribute('data-empty')).toBe('true')

    // Rerendu direct (même arbre) avec une série.
    rerender(
      <ThemeProvider>
        <ThemeSwitcher />
        <SignalPlot {...BASE_PROPS} />
      </ThemeProvider>,
    )
    expect(wrapper.getAttribute('data-empty')).toBeNull()
  })
})

describe('mise à jour incrémentale (pas de recréation)', () => {
  it('série changée → setData seul, même instance', () => {
    const { rerender } = renderPlot()
    const inst = lastInstance()

    rerender(
      <ThemeProvider>
        <ThemeSwitcher />
        <SignalPlot {...BASE_PROPS} series={SERIES_B} />
      </ThemeProvider>,
    )

    expect(fakeCtor.instances).toHaveLength(1)
    expect(lastInstance()).toBe(inst)
    const setDataCalls = inst.calls.filter((c) => c.method === 'setData')
    expect(setDataCalls).toHaveLength(1)
    expect(setDataCalls[0].args[0]).toEqual([SERIES_B.times, SERIES_B.max, SERIES_B.min])
  })

  it('fenêtre changée → setScale x seul, même instance', () => {
    const { rerender } = renderPlot()
    const inst = lastInstance()

    rerender(
      <ThemeProvider>
        <ThemeSwitcher />
        <SignalPlot {...BASE_PROPS} window={{ startS: 2, endS: 8 }} />
      </ThemeProvider>,
    )

    expect(fakeCtor.instances).toHaveLength(1)
    const setScaleCalls = inst.calls.filter((c) => c.method === 'setScale')
    expect(setScaleCalls).toHaveLength(1)
    expect(setScaleCalls[0].args).toEqual(['x', { min: 2, max: 8 }])
    // Le y est auto : pas de setScale('y').
    expect(inst.calls.some((c) => c.method === 'setScale' && c.args[0] === 'y')).toBe(false)
  })

  it('re-rendu identique → aucun setData/setScale supplémentaire', () => {
    const { rerender } = renderPlot()
    const inst = lastInstance()
    const before = inst.calls.length

    rerender(
      <ThemeProvider>
        <ThemeSwitcher />
        <SignalPlot {...BASE_PROPS} />
      </ThemeProvider>,
    )

    expect(inst.calls.length).toBe(before)
  })
})

describe('recréation ciblée', () => {
  it('plotId changé → ancienne instance détruite + nouvelle créée', () => {
    const { rerender } = renderPlot()
    const first = lastInstance()

    rerender(
      <ThemeProvider>
        <ThemeSwitcher />
        <SignalPlot {...BASE_PROPS} plotId="p2" />
      </ThemeProvider>,
    )

    expect(fakeCtor.instances).toHaveLength(2)
    expect(first.destroyed).toBe(true)
    const second = lastInstance()
    expect(second.destroyed).toBe(false)
    expect(second.root.querySelector('canvas')?.id).toBe('p2')
  })

  it('thème résolu changé → ancienne instance détruite + nouvelle créée', () => {
    renderPlot()
    const first = lastInstance()

    act(() => {
      setThemeRef?.('dark')
    })

    expect(document.documentElement.dataset.theme).toBe('dark')
    expect(fakeCtor.instances).toHaveLength(2)
    expect(first.destroyed).toBe(true)
    expect(lastInstance().destroyed).toBe(false)
  })
})

describe('redimensionnement (ResizeObserver)', () => {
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
    observer?.callback([entry], observer as unknown as ResizeObserver)
  }

  beforeEach(() => {
    MockResizeObserver.instances.length = 0
    vi.stubGlobal('ResizeObserver', MockResizeObserver)
  })

  it('appelle setSize avec la largeur observée et notifie onResize', () => {
    const onResize = vi.fn()
    const { wrapper } = renderPlot({ onResize })
    const observer = MockResizeObserver.instances.at(-1)
    expect(observer?.observed).toBe(wrapper)

    triggerResize(640)

    const inst = lastInstance()
    const setSizeCalls = inst.calls.filter((c) => c.method === 'setSize')
    expect(setSizeCalls).toHaveLength(1)
    expect(setSizeCalls[0].args[0]).toEqual({ width: 640, height: 160 })
    expect(onResize).toHaveBeenCalledTimes(1)
    expect(onResize).toHaveBeenCalledWith(640)
  })

  it('honore heightPx dans setSize et se déconnecte au démontage', () => {
    const onResize = vi.fn()
    const { unmount } = renderPlot({ heightPx: 200, onResize })
    const observer = MockResizeObserver.instances.at(-1)

    triggerResize(500)

    expect(lastInstance().calls.find((c) => c.method === 'setSize')?.args[0]).toEqual({
      width: 500,
      height: 200,
    })
    unmount()
    expect(observer?.disconnected).toBe(true)
  })
})

describe('clavier', () => {
  it('Échap → onReset + preventDefault', () => {
    const onReset = vi.fn()
    const { wrapper } = renderPlot({ onReset })

    const event = new KeyboardEvent('keydown', { key: 'Escape', cancelable: true, bubbles: true })
    wrapper.dispatchEvent(event)

    expect(onReset).toHaveBeenCalledTimes(1)
    expect(event.defaultPrevented).toBe(true)
  })

  it('+ / - → onWindowChange : zoom ×/÷ 1.25 centré sur le centre (curseur absent)', () => {
    const onWindowChange = vi.fn()
    const { wrapper } = renderPlot({ onWindowChange })

    fireEvent.keyDown(wrapper, { key: '+' })
    expect(onWindowChange).toHaveBeenLastCalledWith({ startS: 1, endS: 9 })

    // Le parent n'a pas mis à jour la prop : le zoom sortant part de [0,10].
    onWindowChange.mockClear()
    fireEvent.keyDown(wrapper, { key: '-' })
    expect(onWindowChange).toHaveBeenLastCalledWith({ startS: 0, endS: 12.5 }) // clamp ≥ 0
  })

  it('← / → déplacent le curseur de span/50 (×10 avec Maj) via setCursor', () => {
    const { wrapper } = renderPlot()
    const inst = lastInstance()

    fireEvent.keyDown(wrapper, { key: 'ArrowRight' })
    let cursorCalls = inst.calls.filter((c) => c.method === 'setCursor')
    expect(cursorCalls.at(-1)?.args).toEqual([{ left: 208, top: -10 }, true]) // 5 + 0.2

    fireEvent.keyDown(wrapper, { key: 'ArrowLeft', shiftKey: true })
    cursorCalls = inst.calls.filter((c) => c.method === 'setCursor')
    expect(cursorCalls.at(-1)?.args).toEqual([{ left: 128, top: -10 }, true]) // 5.2 − 2 = 3.2
  })

  it('Home / End amènent le curseur aux bornes de la fenêtre', () => {
    const { wrapper } = renderPlot()
    const inst = lastInstance()

    fireEvent.keyDown(wrapper, { key: 'Home' })
    let cursorCalls = inst.calls.filter((c) => c.method === 'setCursor')
    expect(cursorCalls.at(-1)?.args).toEqual([{ left: 0, top: -10 }, true])

    fireEvent.keyDown(wrapper, { key: 'End' })
    cursorCalls = inst.calls.filter((c) => c.method === 'setCursor')
    expect(cursorCalls.at(-1)?.args).toEqual([{ left: 400, top: -10 }, true])
  })
})

describe('sélection par glisser (pointerevents)', () => {
  it('glisser > 8 px → onWindowChange avec la plage convertie (posToVal)', () => {
    const onWindowChange = vi.fn()
    const { wrapper } = renderPlot({ onWindowChange })

    firePointer('pointerdown', wrapper, { button: 0, clientX: 100, pointerId: 1 })
    firePointer('pointermove', wrapper, { clientX: 300, pointerId: 1 })
    // Rectangle de sélection visible pendant le glisser.
    expect(wrapper.querySelectorAll('[aria-hidden="true"]').length).toBe(1)
    expect(onWindowChange).not.toHaveBeenCalled()

    firePointer('pointerup', wrapper, { clientX: 300, pointerId: 1 })

    expect(onWindowChange).toHaveBeenCalledTimes(1)
    expect(onWindowChange).toHaveBeenCalledWith({ startS: 2.5, endS: 7.5 })
    expect(wrapper.querySelectorAll('[aria-hidden="true"]').length).toBe(0)
  })

  it('glisser ≤ 8 px → pas de zoom (clic simple)', () => {
    const onWindowChange = vi.fn()
    const { wrapper } = renderPlot({ onWindowChange })

    firePointer('pointerdown', wrapper, { button: 0, clientX: 100, pointerId: 1 })
    firePointer('pointerup', wrapper, { clientX: 105, pointerId: 1 })

    expect(onWindowChange).not.toHaveBeenCalled()
  })

  it('Maj + glisser → pan : le contenu suit le pointeur, clamping ≥ 0', () => {
    const onWindowChange = vi.fn()
    const { wrapper } = renderPlot({ window: { startS: 4, endS: 14 }, onWindowChange })

    firePointer('pointerdown', wrapper, { button: 0, shiftKey: true, clientX: 100, pointerId: 1 })
    firePointer('pointerup', wrapper, { clientX: 200, pointerId: 1 })

    // dt = posToVal(100) − posToVal(200) = 6.5 − 9 = −2.5 → [4−2.5, 14−2.5]
    expect(onWindowChange).toHaveBeenCalledTimes(1)
    expect(onWindowChange).toHaveBeenCalledWith({ startS: 1.5, endS: 11.5 })
  })

  it('pan clamped dans fullRange', () => {
    const onWindowChange = vi.fn()
    const { wrapper } = renderPlot({
      window: { startS: 4, endS: 14 },
      fullRange: { startS: 0, endS: 20 },
      onWindowChange,
    })

    firePointer('pointerdown', wrapper, { button: 1, clientX: 300, pointerId: 1 })
    firePointer('pointerup', wrapper, { clientX: 0, pointerId: 1 })

    // dt = posToVal(300) − posToVal(0) = 11.5 − 4 = 7.5 → [11.5, 21.5] → clamp [10, 20]
    expect(onWindowChange).toHaveBeenCalledWith({ startS: 10, endS: 20 })
  })

  it('double-clic → onReset', () => {
    const onReset = vi.fn()
    const { wrapper } = renderPlot({ onReset })

    fireEvent.doubleClick(wrapper)

    expect(onReset).toHaveBeenCalledTimes(1)
  })
})

describe('molette (zoom non-passif)', () => {
  it('wheel up → zoom ×1.25 centré, preventDefault, clamp ≥ 0', () => {
    const onWindowChange = vi.fn()
    const { wrapper } = renderPlot({ onWindowChange })

    const event = new WheelEvent('wheel', { deltaY: -100, cancelable: true })
    wrapper.dispatchEvent(event)

    expect(event.defaultPrevented).toBe(true)
    expect(onWindowChange).toHaveBeenCalledTimes(1)
    // span 10 → 8 centré sur 5 : [1, 9]
    expect(onWindowChange).toHaveBeenCalledWith({ startS: 1, endS: 9 })
  })

  it('wheel down → zoom ÷1.25 clamped (départ ≥ 0)', () => {
    const onWindowChange = vi.fn()
    const { wrapper } = renderPlot({ onWindowChange })

    const event = new WheelEvent('wheel', { deltaY: 100, cancelable: true })
    wrapper.dispatchEvent(event)

    // span 10 → 12.5 centré sur 5 : [−1.25, 11.25] → clamp [0, 12.5]
    expect(onWindowChange).toHaveBeenCalledWith({ startS: 0, endS: 12.5 })
  })
})

describe('curseur + infobulle', () => {
  it('affiche le temps et les valeurs min/max du bucket le plus proche (unités incluses)', () => {
    renderPlot({ units: 'raw' })

    act(() => {
      lastInstance().setCursor({ left: 200, top: -10 }, true)
    })

    expect(screen.getByText('t = 5.0 s')).toBeTruthy()
    // Bucket t=5 (index 5) : min = −9, max = 12.
    expect(screen.getByText(/Biceps G : -9\.0 – 12\.0 raw/)).toBeTruthy()
  })

  it('masque l’infobulle quand le curseur sort du tracé', () => {
    renderPlot({ units: 'raw' })

    act(() => {
      lastInstance().setCursor({ left: 200, top: -10 }, true)
    })
    expect(screen.getByText('t = 5.0 s')).toBeTruthy()

    // Au départ du survol, uPlot masque le curseur (left = -10) ET déclenche
    // le hook setCursor (updateCursor(null, true, true)) : l'infobulle suit.
    act(() => {
      lastInstance().setCursor({ left: -10, top: -10 }, true)
    })
    expect(screen.queryByText('t = 5.0 s')).toBeNull()
  })
})

describe('synchronisation de curseur entre panneaux', () => {
  it('le broadcast du source met à jour la cible (sans reboucle, source ignoré)', () => {
    render(
      <ThemeProvider>
        <ThemeSwitcher />
        <SignalPlot {...BASE_PROPS} plotId="a" cursorGroupId="g" ariaLabel="A" />
        <SignalPlot
          {...BASE_PROPS}
          plotId="b"
          color="#d97706"
          label="Triceps G"
          ariaLabel="B"
          cursorGroupId="g"
        />
      </ThemeProvider>,
    )
    const a = fakeCtor.instances[0]
    const b = fakeCtor.instances[1]

    act(() => {
      a.setCursor({ left: 200, top: -10 }, true) // t = 5 s
    })

    // Cible : même fenêtre [0,10] → valToPos(5) = 200, ligne horizontale masquée.
    const bCursorCalls = b.calls.filter((c) => c.method === 'setCursor')
    expect(bCursorCalls).toHaveLength(1)
    expect(bCursorCalls[0].args[0]).toEqual({ left: 200, top: -10 })
    // Source : seul l'appel d'origine, aucun rebroadcast en boucle.
    const aCursorCalls = a.calls.filter((c) => c.method === 'setCursor')
    expect(aCursorCalls).toHaveLength(1)
  })

  it('une cible dont la fenêtre ne contient pas t est ignorée', () => {
    render(
      <ThemeProvider>
        <ThemeSwitcher />
        <SignalPlot {...BASE_PROPS} plotId="a" cursorGroupId="g" ariaLabel="A" />
        <SignalPlot
          {...BASE_PROPS}
          plotId="b"
          window={{ startS: 6, endS: 10 }}
          ariaLabel="B"
          cursorGroupId="g"
        />
      </ThemeProvider>,
    )
    const a = fakeCtor.instances[0]
    const b = fakeCtor.instances[1]

    act(() => {
      a.setCursor({ left: 200, top: -10 }, true) // t = 5 s, hors fenêtre de b [6,10]
    })

    expect(b.calls.filter((c) => c.method === 'setCursor')).toHaveLength(0)
  })
})

describe('mode superposé (overlay)', () => {
  it('crée une instance 1+2N colonnes avec couleurs/libellés par canal, sans bande d’enveloppe', () => {
    renderPlot({ overlay: [OVERLAY_A, OVERLAY_B] })

    expect(fakeCtor.instances).toHaveLength(1)
    const inst = lastInstance()
    // Données : [temps commun, maxA, minA, maxB, minB] (une seule colonne x).
    expect(inst.data).toEqual([
      SERIES_A.times,
      SERIES_A.max,
      SERIES_A.min,
      SERIES_B.max,
      SERIES_B.min,
    ])
    // 1 (axe x) + 2 × 2 canaux = 5 séries.
    expect(inst.opts.series).toHaveLength(5)
    expect(inst.opts.series?.[1]).toMatchObject({ label: 'Pectoral droit', stroke: '#0b6bcb' })
    expect(inst.opts.series?.[2]?.stroke).toBe('rgba(11, 107, 203, 0.45)')
    expect(inst.opts.series?.[3]).toMatchObject({ label: 'Pectoral gauche', stroke: '#d97706' })
    expect(inst.opts.series?.[4]?.stroke).toBe('rgba(217, 119, 6, 0.45)')
  })

  it('simple → superposé : le nombre de colonnes change → recréation de l’instance', () => {
    const { rerender } = renderPlot()
    const first = lastInstance()
    expect(first.data).toHaveLength(3)

    rerender(
      <ThemeProvider>
        <ThemeSwitcher />
        <SignalPlot {...BASE_PROPS} overlay={[OVERLAY_A, OVERLAY_B]} ariaLabel="Overlay" />
      </ThemeProvider>,
    )

    expect(fakeCtor.instances).toHaveLength(2)
    expect(first.destroyed).toBe(true)
    const second = lastInstance()
    expect(second.data).toHaveLength(5)
    expect(second.opts.series).toHaveLength(5)
  })

  it('superposé → simple : recréation inverse', () => {
    const { rerender } = renderPlot({ overlay: [OVERLAY_A, OVERLAY_B] })
    const first = lastInstance()
    expect(first.data).toHaveLength(5)

    rerender(
      <ThemeProvider>
        <ThemeSwitcher />
        <SignalPlot {...BASE_PROPS} ariaLabel="Simple" />
      </ThemeProvider>,
    )

    expect(fakeCtor.instances).toHaveLength(2)
    expect(first.destroyed).toBe(true)
    const second = lastInstance()
    expect(second.data).toEqual([SERIES_A.times, SERIES_A.max, SERIES_A.min])
    expect(second.opts.series).toHaveLength(3)
  })

  it('série changée (même nombre de canaux) → setData seul, pas de recréation', () => {
    const { rerender } = renderPlot({ overlay: [OVERLAY_A, OVERLAY_B] })
    const inst = lastInstance()

    const seriesB2: SignalChannelSeries = { ...SERIES_B, max: TIMES.map((t) => (t + 1) * 3) }
    rerender(
      <ThemeProvider>
        <ThemeSwitcher />
        <SignalPlot
          {...BASE_PROPS}
          overlay={[OVERLAY_A, { ...OVERLAY_B, series: seriesB2 }]}
          ariaLabel="Overlay"
        />
      </ThemeProvider>,
    )

    expect(fakeCtor.instances).toHaveLength(1)
    expect(lastInstance()).toBe(inst)
    const setDataCalls = inst.calls.filter((c) => c.method === 'setData')
    expect(setDataCalls).toHaveLength(1)
    expect(setDataCalls[0].args[0]).toEqual([
      SERIES_A.times,
      SERIES_A.max,
      SERIES_A.min,
      seriesB2.max,
      SERIES_B.min,
    ])
  })

  it('canal de longueur divergente → colonnes null (non tracé, rien n’est inventé)', () => {
    const shortB: SignalChannelSeries = {
      ...SERIES_B,
      times: TIMES.slice(0, 5),
      min: SERIES_B.min.slice(0, 5),
      max: SERIES_B.max.slice(0, 5),
    }
    renderPlot({ overlay: [OVERLAY_A, { ...OVERLAY_B, series: shortB }] })

    const inst = lastInstance()
    // Référence = A (11 pts) ; B diverge → ses colonnes max/min sont null.
    expect(inst.data).toHaveLength(5)
    expect(inst.data[3]).toEqual(Array(11).fill(null))
    expect(inst.data[4]).toEqual(Array(11).fill(null))
  })

  it('infobulle : une ligne par canal avec valeurs min/max du bucket le plus proche', () => {
    renderPlot({ units: 'raw', overlay: [OVERLAY_A, OVERLAY_B] })

    act(() => {
      lastInstance().setCursor({ left: 200, top: -10 }, true) // t = 5 s
    })

    expect(screen.getByText('t = 5.0 s')).toBeTruthy()
    expect(screen.getByText(/Pectoral droit : -9\.0 – 12\.0 raw/)).toBeTruthy()
    expect(screen.getByText(/Pectoral gauche : 5\.0 – 6\.0 raw/)).toBeTruthy()
  })

  it('marque data-empty quand aucun canal superposé n’a de série', () => {
    const { wrapper } = renderPlot({
      overlay: [
        { ...OVERLAY_A, series: null },
        { ...OVERLAY_B, series: null },
      ],
    })

    expect(wrapper.getAttribute('data-empty')).toBe('true')
  })
})
