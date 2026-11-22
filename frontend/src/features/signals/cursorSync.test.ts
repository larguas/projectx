import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type uPlot from 'uplot'

import {
  __resetCursorRegistry,
  broadcastCursorX,
  isInCursorBroadcast,
  registerCursorPlot,
  unregisterCursorPlot,
} from './cursorSync'

/**
 * Fake minimal de `uPlot` : seule la surface utilisée par `cursorSync` est
 * implémentée (`scales.x`, `valToPos`, `setCursor`). `valToPos` est linéaire
 * sur une zone de 100 px, ce qui rend les positions attendues calculables.
 */
function makeFakePlot(min: number, max: number) {
  const plot = {
    scales: { x: { min, max } },
    valToPos: vi.fn((val: number) => ((val - min) / (max - min)) * 100),
    setCursor: vi.fn(),
  }
  return { ...plot, up: plot as unknown as uPlot }
}

describe('cursorSync', () => {
  beforeEach(() => {
    __resetCursorRegistry()
  })

  afterEach(() => {
    __resetCursorRegistry()
  })

  it('propage la valeur x aux autres plots du groupe (top: -10, hook déclenché)', () => {
    const a = makeFakePlot(0, 10)
    const b = makeFakePlot(0, 10)
    registerCursorPlot('g', 'a', a.up)
    registerCursorPlot('g', 'b', b.up)

    broadcastCursorX('g', 'a', 5)

    expect(b.setCursor).toHaveBeenCalledTimes(1)
    expect(b.setCursor).toHaveBeenCalledWith({ left: 50, top: -10 }, true)
    // Le source ne reçoit pas son propre broadcast.
    expect(a.setCursor).not.toHaveBeenCalled()
  })

  it('ignore les cibles dont la fenêtre x ne contient pas la valeur', () => {
    const a = makeFakePlot(0, 10)
    const outside = makeFakePlot(6, 8)
    const inside = makeFakePlot(4, 7)
    registerCursorPlot('g', 'a', a.up)
    registerCursorPlot('g', 'outside', outside.up)
    registerCursorPlot('g', 'inside', inside.up)

    broadcastCursorX('g', 'a', 5)

    expect(outside.setCursor).not.toHaveBeenCalled()
    expect(inside.setCursor).toHaveBeenCalledTimes(1)
    // Même ordre d'opérations que le fake : (5 - 4) / (7 - 4) * 100.
    expect(inside.setCursor).toHaveBeenCalledWith({ left: (1 / 3) * 100, top: -10 }, true)
  })

  it('ignore les valeurs non finies', () => {
    const a = makeFakePlot(0, 10)
    const b = makeFakePlot(0, 10)
    registerCursorPlot('g', 'a', a.up)
    registerCursorPlot('g', 'b', b.up)

    broadcastCursorX('g', 'a', Number.NaN)
    broadcastCursorX('g', 'a', Number.POSITIVE_INFINITY)

    expect(b.setCursor).not.toHaveBeenCalled()
  })

  it('ne rebroadcaste pas pendant un broadcast (garde anti-boucle)', () => {
    const a = makeFakePlot(0, 10)
    const b = makeFakePlot(0, 10)
    registerCursorPlot('g', 'a', a.up)
    registerCursorPlot('g', 'b', b.up)

    // Le hook de la cible tente de relancer un broadcast : il doit être ignoré.
    b.setCursor.mockImplementation(() => {
      expect(isInCursorBroadcast()).toBe(true)
      broadcastCursorX('g', 'b', 6)
    })

    broadcastCursorX('g', 'a', 5)

    expect(b.setCursor).toHaveBeenCalledTimes(1)
    expect(a.setCursor).not.toHaveBeenCalled()
    expect(isInCursorBroadcast()).toBe(false)
  })

  it('isole les groupes : un autre groupe ne reçoit rien', () => {
    const a = makeFakePlot(0, 10)
    const other = makeFakePlot(0, 10)
    registerCursorPlot('g', 'a', a.up)
    registerCursorPlot('h', 'other', other.up)

    broadcastCursorX('g', 'a', 5)

    expect(other.setCursor).not.toHaveBeenCalled()
  })

  it('désenregistre un plot (inopérant s’il n’est pas enregistré)', () => {
    const a = makeFakePlot(0, 10)
    const b = makeFakePlot(0, 10)
    registerCursorPlot('g', 'a', a.up)
    registerCursorPlot('g', 'b', b.up)
    unregisterCursorPlot('g', 'b')
    unregisterCursorPlot('inconnu', 'x') // ne doit pas lever

    broadcastCursorX('g', 'a', 5)

    expect(b.setCursor).not.toHaveBeenCalled()
  })

  it('re-enregistrer un plot remplace son instance', () => {
    const a = makeFakePlot(0, 10)
    const b1 = makeFakePlot(0, 10)
    const b2 = makeFakePlot(0, 10)
    registerCursorPlot('g', 'a', a.up)
    registerCursorPlot('g', 'b', b1.up)
    registerCursorPlot('g', 'b', b2.up)

    broadcastCursorX('g', 'a', 5)

    expect(b1.setCursor).not.toHaveBeenCalled()
    expect(b2.setCursor).toHaveBeenCalledTimes(1)
  })

  it('__resetCursorRegistry vide tout le registre', () => {
    const a = makeFakePlot(0, 10)
    const b = makeFakePlot(0, 10)
    registerCursorPlot('g', 'a', a.up)
    registerCursorPlot('g', 'b', b.up)

    __resetCursorRegistry()
    broadcastCursorX('g', 'a', 5)

    expect(b.setCursor).not.toHaveBeenCalled()
  })
})
