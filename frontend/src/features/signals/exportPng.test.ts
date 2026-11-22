import { afterEach, describe, expect, it, vi } from 'vitest'

import { composePanels, downloadCanvas, LABEL_GUTTER_PX, TITLE_BAND_PX } from './exportPng'
import type { PngPanel } from './exportPng'

function makePanel(width: number, height: number): HTMLCanvasElement {
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  return canvas
}

function makePanels(): { a: PngPanel; b: PngPanel } {
  return [
    {
      a: { canvas: makePanel(300, 100), label: 'EMG · biceps', color: '#0b6bcb' },
      b: { canvas: makePanel(200, 80), label: 'IMU x', color: '#d97706' },
    },
  ][0]
}

afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  document.documentElement.style.removeProperty('--card')
  document.documentElement.style.removeProperty('--foreground')
})

describe('composePanels — dimensions (jsdom, pas de contexte 2D)', () => {
  it('largeur = gouttière + plus large canvas ; hauteur = bandeau + panneaux + gaps', () => {
    const { a, b } = makePanels()
    const out = composePanels([a, b], { title: 'Séance 123' })
    expect(out.width).toBe(LABEL_GUTTER_PX + 300)
    expect(out.height).toBe(TITLE_BAND_PX + 100 + 80 + 8) // gap par défaut 8
  })

  it('aucun panneau : gouttière seule, bandeau titre quand même', () => {
    const out = composePanels([], { title: 'Séance 123' })
    expect(out.width).toBe(LABEL_GUTTER_PX)
    expect(out.height).toBe(TITLE_BAND_PX)
  })

  it('un seul panneau, sans gap', () => {
    const { a } = makePanels()
    const out = composePanels([a], { title: 'Séance 123' })
    expect(out.width).toBe(LABEL_GUTTER_PX + 300)
    expect(out.height).toBe(TITLE_BAND_PX + 100)
  })

  it('honore gapPx', () => {
    const { a, b } = makePanels()
    const out = composePanels([a, b], { title: 'Séance 123', gapPx: 20 })
    expect(out.height).toBe(TITLE_BAND_PX + 100 + 80 + 20)
  })
})

type CtxCall =
  | { op: 'fillRect'; style: string; x: number; y: number; w: number; h: number }
  | { op: 'fillText'; text: string; x: number; y: number; style: string }

function makeFakeCtx() {
  const log: CtxCall[] = []
  const images: Array<{ src: HTMLCanvasElement; x: number; y: number }> = []
  let fillStyle = ''
  const ctx = {
    set fillStyle(value: string) {
      fillStyle = value
    },
    get fillStyle() {
      return fillStyle
    },
    font: '',
    textBaseline: '',
    fillRect: vi.fn((x: number, y: number, w: number, h: number) => {
      log.push({ op: 'fillRect', style: fillStyle, x, y, w, h })
    }),
    fillText: vi.fn((text: string, x: number, y: number) => {
      log.push({ op: 'fillText', text, x, y, style: fillStyle })
    }),
    drawImage: vi.fn((src: CanvasImageSource, x: number, y: number) => {
      images.push({ src: src as HTMLCanvasElement, x, y })
    }),
  }
  return { ctx: ctx as unknown as CanvasRenderingContext2D, log, images }
}

describe('composePanels — rendu (contexte 2D mocké)', () => {
  it('fond `--card`, titre en `--foreground`, libellés aux couleurs des canaux, ordre respecté', () => {
    document.documentElement.style.setProperty('--card', 'rgb(1, 2, 3)')
    document.documentElement.style.setProperty('--foreground', 'rgb(4, 5, 6)')
    const { a, b } = makePanels()
    const fake = makeFakeCtx()
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(fake.ctx)

    const out = composePanels([a, b], { title: 'Séance 123' })

    expect(out.width).toBe(LABEL_GUTTER_PX + 300)
    // Fond : toute la surface, couleur `--card`.
    const background = fake.log.find((c) => c.op === 'fillRect')
    expect(background).toEqual({
      op: 'fillRect',
      style: 'rgb(1, 2, 3)',
      x: 0,
      y: 0,
      w: LABEL_GUTTER_PX + 300,
      h: TITLE_BAND_PX + 100 + 80 + 8,
    })
    // Texte : titre global puis libellés de canaux, dans l'ordre des panneaux.
    const texts = fake.log.filter((c) => c.op === 'fillText')
    expect(texts).toEqual([
      { op: 'fillText', text: 'Séance 123', x: 8, y: TITLE_BAND_PX / 2, style: 'rgb(4, 5, 6)' },
      { op: 'fillText', text: 'EMG · biceps', x: 8, y: TITLE_BAND_PX + 50, style: '#0b6bcb' },
      { op: 'fillText', text: 'IMU x', x: 8, y: TITLE_BAND_PX + 100 + 8 + 40, style: '#d97706' },
    ])
    // Canvases : dans l'ordre, décalés de la gouttière, sous le bandeau.
    expect(fake.images).toEqual([
      { src: a.canvas, x: LABEL_GUTTER_PX, y: TITLE_BAND_PX },
      { src: b.canvas, x: LABEL_GUTTER_PX, y: TITLE_BAND_PX + 100 + 8 },
    ])
  })

  it('tronque les libellés très longs avec une ellipse', () => {
    const fake = makeFakeCtx()
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(fake.ctx)

    composePanels([{ canvas: makePanel(100, 50), label: 'x'.repeat(60), color: '#0b6bcb' }], {
      title: 'T',
    })

    const texts = fake.log.filter((c) => c.op === 'fillText')
    const label = texts.find((t) => t.style === '#0b6bcb')
    expect(label?.op).toBe('fillText')
    if (label && label.op === 'fillText') {
      expect(label.text).toHaveLength(48)
      expect(label.text.endsWith('…')).toBe(true)
    }
  })
})

describe('downloadCanvas', () => {
  function stubUrl() {
    const createObjectURL = vi.fn(() => 'blob:test-url')
    const revokeObjectURL = vi.fn()
    vi.stubGlobal('URL', { createObjectURL, revokeObjectURL })
    return { createObjectURL, revokeObjectURL }
  }

  it('télécharge le blob PNG sous le nom demandé puis nettoie l’URL', () => {
    const url = stubUrl()
    const clickSpy = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {})
    const canvas = makePanel(10, 10)
    const blob = new Blob(['png'], { type: 'image/png' })
    const toBlob = vi
      .spyOn(canvas, 'toBlob')
      .mockImplementation((callback: BlobCallback) => callback(blob))

    downloadCanvas(canvas, 'seance-123-signals.png')

    expect(toBlob).toHaveBeenCalledWith(expect.any(Function), 'image/png')
    const anchor = clickSpy.mock.instances[0] as unknown as HTMLAnchorElement
    expect(anchor.download).toBe('seance-123-signals.png')
    expect(anchor.href).toBe('blob:test-url')
    expect(url.createObjectURL).toHaveBeenCalledWith(blob)
    expect(url.revokeObjectURL).toHaveBeenCalledWith('blob:test-url')
    // L’ancrage est retiré du DOM après le clic.
    expect(document.body.contains(anchor)).toBe(false)
  })

  it('ne fait rien si le blob est indisponible (jsdom sans canvas)', () => {
    const url = stubUrl()
    const clickSpy = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {})
    const canvas = makePanel(10, 10)
    vi.spyOn(canvas, 'toBlob').mockImplementation((callback: BlobCallback) => callback(null))

    downloadCanvas(canvas, 'x.png')

    expect(clickSpy).not.toHaveBeenCalled()
    expect(url.createObjectURL).not.toHaveBeenCalled()
    expect(url.revokeObjectURL).not.toHaveBeenCalled()
  })
})
