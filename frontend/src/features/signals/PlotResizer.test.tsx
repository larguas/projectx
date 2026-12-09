import { fireEvent, render, screen } from '@testing-library/react'
import { act, useState } from 'react'
import { describe, expect, it } from 'vitest'

import {
  DEFAULT_HEIGHT_PX,
  PLOT_MAX_HEIGHT_PX,
  PLOT_MIN_HEIGHT_PX,
  PlotResizer,
  clampPlotHeight,
  readStoredPlotHeight,
} from './PlotResizer'

/**
 * jsdom n'a pas de `PointerEvent` : on dispatche un Event porteur des champs
 * lus par les handlers React (même approche que `SignalPlot.test.tsx`).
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

function Harness({ initial = DEFAULT_HEIGHT_PX }: { initial?: number }) {
  const [height, setHeight] = useState(initial)
  return (
    <>
      <PlotResizer heightPx={height} onHeightChange={setHeight} />
      <output data-testid="height">{height}</output>
    </>
  )
}

describe('clampPlotHeight', () => {
  it('borne entre le minimum et le maximum et arrondit', () => {
    expect(clampPlotHeight(50)).toBe(PLOT_MIN_HEIGHT_PX)
    expect(clampPlotHeight(5000)).toBe(PLOT_MAX_HEIGHT_PX)
    expect(clampPlotHeight(240.6)).toBe(241)
  })
})

describe('readStoredPlotHeight', () => {
  it('retourne le défaut quand aucune préférence n’est mémorisée', () => {
    expect(readStoredPlotHeight()).toBe(DEFAULT_HEIGHT_PX)
  })

  it('relit une hauteur mémorisée et borne les valeurs hors plage', () => {
    window.localStorage.setItem('signals.plot-height', '480')
    expect(readStoredPlotHeight()).toBe(480)
    window.localStorage.setItem('signals.plot-height', '10')
    expect(readStoredPlotHeight()).toBe(PLOT_MIN_HEIGHT_PX)
    window.localStorage.setItem('signals.plot-height', 'pas-un-nombre')
    expect(readStoredPlotHeight()).toBe(DEFAULT_HEIGHT_PX)
  })
})

describe('PlotResizer', () => {
  it('expose un séparateur horizontal accessible avec la hauteur courante', () => {
    render(<Harness initial={300} />)
    const handle = screen.getByRole('slider', {
      name: 'Redimensionner la hauteur du graphique',
    })
    expect(handle).toHaveAttribute('aria-orientation', 'horizontal')
    expect(handle).toHaveAttribute('aria-valuenow', '300')
    expect(handle).toHaveAttribute('aria-valuemin', String(PLOT_MIN_HEIGHT_PX))
    expect(handle).toHaveAttribute('aria-valuemax', String(PLOT_MAX_HEIGHT_PX))
    expect(handle).toHaveAttribute('tabindex', '0')
  })

  it('agrandit/rétrécit au clavier (flèches) et mémorise la préférence', () => {
    render(<Harness initial={240} />)
    const handle = screen.getByRole('slider')

    fireEvent.keyDown(handle, { key: 'ArrowDown' })
    expect(screen.getByTestId('height')).toHaveTextContent('272')

    fireEvent.keyDown(handle, { key: 'ArrowUp' })
    expect(screen.getByTestId('height')).toHaveTextContent('240')

    fireEvent.keyDown(handle, { key: 'End' })
    expect(screen.getByTestId('height')).toHaveTextContent(String(PLOT_MAX_HEIGHT_PX))
    expect(window.localStorage.getItem('signals.plot-height')).toBe(String(PLOT_MAX_HEIGHT_PX))

    fireEvent.keyDown(handle, { key: 'Home' })
    expect(screen.getByTestId('height')).toHaveTextContent(String(PLOT_MIN_HEIGHT_PX))
  })

  it('redimensionne au glisser pointeur et mémorise la hauteur finale', () => {
    render(<Harness initial={240} />)
    const handle = screen.getByRole('slider')

    firePointer('pointerdown', handle, { button: 0, pointerId: 1, clientY: 100 })
    firePointer('pointermove', handle, { pointerId: 1, clientY: 160 })
    expect(screen.getByTestId('height')).toHaveTextContent('300')
    // Autre pointeur : ignoré.
    firePointer('pointermove', handle, { pointerId: 2, clientY: 400 })
    expect(screen.getByTestId('height')).toHaveTextContent('300')
    firePointer('pointerup', handle, { pointerId: 1 })
    expect(window.localStorage.getItem('signals.plot-height')).toBe('300')
  })

  it('borne le glisser aux extrêmes', () => {
    render(<Harness initial={130} />)
    const handle = screen.getByRole('slider')

    firePointer('pointerdown', handle, { button: 0, pointerId: 1, clientY: 100 })
    // Glisser vers le haut de 200 px : 130 − 200 = −70 → borné au minimum.
    firePointer('pointermove', handle, { pointerId: 1, clientY: -100 })
    expect(screen.getByTestId('height')).toHaveTextContent(String(PLOT_MIN_HEIGHT_PX))
  })
})
