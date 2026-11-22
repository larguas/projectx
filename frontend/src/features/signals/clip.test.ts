import { describe, expect, it } from 'vitest'

import {
  annotationMarkersInWindow,
  clipPhasesToWindow,
  clipSeriesToWindow,
  closestTimeIndex,
  markersInWindow,
} from './clip'
import type { AnnotationMarker, SignalChannelSeries, SignalWindow } from './types'

const WIN: SignalWindow = { startS: 10, endS: 20 }

describe('clipPhasesToWindow', () => {
  it('conserve une phase entièrement dans la fenêtre à l’identique', () => {
    expect(clipPhasesToWindow([{ startS: 12, endS: 15 }], WIN)).toEqual([{ startS: 12, endS: 15 }])
  })

  it('recoupe les phases qui débordent de la fenêtre', () => {
    expect(
      clipPhasesToWindow(
        [
          { startS: 5, endS: 14 },
          { startS: 16, endS: 30 },
          { startS: 0, endS: 60 },
        ],
        WIN,
      ),
    ).toEqual([
      { startS: 10, endS: 14 },
      { startS: 16, endS: 20 },
      { startS: 10, endS: 20 },
    ])
  })

  it('supprime les phases hors fenêtre, même en simple contact de borne', () => {
    expect(
      clipPhasesToWindow(
        [
          { startS: 0, endS: 5 }, // avant
          { startS: 25, endS: 40 }, // après
          { startS: 0, endS: 10 }, // touche la borne basse
          { startS: 20, endS: 30 }, // touche la borne haute
        ],
        WIN,
      ),
    ).toEqual([])
  })

  it('renvoie un tableau vide pour une entrée vide', () => {
    expect(clipPhasesToWindow([], WIN)).toEqual([])
  })
})

describe('markersInWindow', () => {
  const markers = [
    { timeS: 9.9, label: 'a' },
    { timeS: 10, label: 'b' },
    { timeS: 15, label: 'c' },
    { timeS: 20, label: 'd' },
    { timeS: 20.1, label: 'e' },
  ]

  it('garde les marqueurs dans la fenêtre, bornes incluses', () => {
    expect(markersInWindow(markers, WIN)).toEqual([markers[1], markers[2], markers[3]])
  })

  it('préserve l’identité des objets d’origine', () => {
    const out = markersInWindow(markers, WIN)
    expect(out).toHaveLength(3)
    for (const m of out) {
      expect(markers).toContain(m)
    }
  })
})

describe('annotationMarkersInWindow', () => {
  const annotations: AnnotationMarker[] = [
    { kind: 'set_start', offsetS: 9.5, text: '' },
    { kind: 'rep_start', offsetS: 10, text: 'r1' },
    { kind: 'note', offsetS: 12.5, text: 'pause' },
    { kind: 'set_end', offsetS: 20, text: '' },
    { kind: 'artifact', offsetS: 42, text: 'bruit' },
  ]

  it('filtre sur offsetS, bornes incluses', () => {
    const out = annotationMarkersInWindow(annotations, WIN)
    expect(out.map((a) => a.kind)).toEqual(['rep_start', 'note', 'set_end'])
  })

  it('renvoie les annotations d’origine (pas de copie)', () => {
    const out = annotationMarkersInWindow(annotations, WIN)
    expect(out[0]).toBe(annotations[1])
    expect(out[2]).toBe(annotations[3])
  })
})

function makeSeries(times: number[]): SignalChannelSeries {
  return {
    channel: 1,
    label: 'ch_01',
    startS: times.length ? times[0] : null,
    endS: times.length ? times[times.length - 1] : null,
    nPoints: times.length,
    times,
    min: times.map((t) => -t),
    max: times.map((t) => t),
  }
}

describe('clipSeriesToWindow', () => {
  const series = makeSeries([0, 1, 2, 3, 4, 5, 6, 7, 8, 9])

  it('inclut le dernier bucket ≤ startS et le premier ≥ endS (pas de trou aux bords)', () => {
    const out = clipSeriesToWindow(series, { startS: 2.2, endS: 5.7 })
    expect(out.times).toEqual([2, 3, 4, 5, 6])
    expect(out.min).toEqual([-2, -3, -4, -5, -6])
    expect(out.max).toEqual([2, 3, 4, 5, 6])
  })

  it('renvoie toute la série quand la fenêtre couvre les données', () => {
    const out = clipSeriesToWindow(series, { startS: 0, endS: 9 })
    expect(out.times).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9])
  })

  it('gère des bornes alignées sur des buckets', () => {
    const out = clipSeriesToWindow(series, { startS: 3, endS: 5 })
    expect(out.times).toEqual([3, 4, 5])
  })

  it('renvoie des tableaux vides quand la fenêtre débute juste après les données', () => {
    const out = clipSeriesToWindow(series, { startS: 9.5, endS: 12 })
    expect(out).toEqual({ times: [], min: [], max: [] })
  })

  it('couvre toute la plage visible même sans bucket dans la fenêtre', () => {
    const sparse = makeSeries([0, 2, 4])
    const out = clipSeriesToWindow(sparse, { startS: 1, endS: 3 })
    expect(out.times).toEqual([0, 2, 4])
  })

  it('renvoie des tableaux vides sans chevauchement', () => {
    expect(clipSeriesToWindow(series, { startS: 10, endS: 20 })).toEqual({
      times: [],
      min: [],
      max: [],
    })
    expect(clipSeriesToWindow(series, { startS: -5, endS: -1 })).toEqual({
      times: [],
      min: [],
      max: [],
    })
  })

  it('gère une série vide', () => {
    expect(clipSeriesToWindow(makeSeries([]), WIN)).toEqual({ times: [], min: [], max: [] })
  })

  it('ne modifie jamais la série d’entrée', () => {
    const before = series.times.slice()
    clipSeriesToWindow(series, { startS: 2.2, endS: 5.7 })
    expect(series.times).toEqual(before)
    expect(series.nPoints).toBe(10)
  })
})

describe('closestTimeIndex', () => {
  const times = [0, 1, 2, 3, 4]

  it('sature aux bornes pour des instants hors série', () => {
    expect(closestTimeIndex(times, -5)).toBe(0)
    expect(closestTimeIndex(times, 99)).toBe(4)
  })

  it('renvoie le bucket le plus proche', () => {
    expect(closestTimeIndex(times, 1.4)).toBe(1)
    expect(closestTimeIndex(times, 1.6)).toBe(2)
    expect(closestTimeIndex(times, 2)).toBe(2)
  })

  it('en cas d’équipotence choisit le bucket antérieur', () => {
    expect(closestTimeIndex([0, 2], 1)).toBe(0)
  })

  it('renvoie -1 pour une série vide', () => {
    expect(closestTimeIndex([], 5)).toBe(-1)
  })
})
