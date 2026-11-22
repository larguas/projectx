/**
 * F12 — Export PNG des panneaux de signaux empilés (brief B, §export).
 *
 * Composite verticalement : bandeau titre global (36 px, texte en police
 * système, couleur `--foreground` lue des tokens), puis chaque canvas uPlot
 * avec son libellé de canal à gauche dans la gouttière (couleur du canal).
 * Fond = surface (`--card`). Travail pur DOM/canvas : pas de fetch, pas de
 * chaîne i18n (les textes arrivent déjà localisés par l'appelant), pas de
 * dépendance nouvelle.
 */
import { readChartTheme } from '../../lib/chart-theme'

/** Un plot à empiler dans l'image exportée. */
export interface PngPanel {
  /** Canvas rendu par uPlot (sa backing store, pixels device). */
  canvas: HTMLCanvasElement
  /** Libellé du canal (déjà localisé) — dessiné dans la gouttière gauche. */
  label: string
  /** Couleur résolue du canal (token `--chart-N`) pour le libellé. */
  color: string
}

export interface PngExportOptions {
  /** Titre global de l'image (déjà localisé). */
  title: string
  /** Espacement vertical entre panneaux empilés, en px (défaut 8). */
  gapPx?: number
}

/** Hauteur du bandeau titre global, en px. */
export const TITLE_BAND_PX = 36
/** Gouttière gauche réservée aux libellés de panneaux, en px. */
export const LABEL_GUTTER_PX = 120
const DEFAULT_GAP_PX = 8
/** Décalage x des textes dans la gouttière, en px. */
const TEXT_X_PX = 8
/** Les libellés plus longs sont tronqués avec une ellipse. */
const MAX_LABEL_CHARS = 48

function truncate(text: string): string {
  return text.length > MAX_LABEL_CHARS ? `${text.slice(0, MAX_LABEL_CHARS - 1)}…` : text
}

/**
 * Rend tous les panneaux empilés dans un canvas neuf et le retourne.
 *
 * Dimensions : largeur = max(LABEL_GUTTER_PX, LABEL_GUTTER_PX + plus large
 * canvas) ; hauteur = TITLE_BAND_PX + Σ hauteurs de canvas + gap × (n − 1).
 *
 * Degrade proprement sans contexte 2D (jsdom) : le canvas de sortie est tout
 * de même retourné, aux bonnes dimensions.
 */
export function composePanels(
  panels: readonly PngPanel[],
  opts: PngExportOptions,
): HTMLCanvasElement {
  const gapPx = opts.gapPx ?? DEFAULT_GAP_PX

  let maxCanvasWidth = 0
  for (const panel of panels) {
    if (panel.canvas.width > maxCanvasWidth) {
      maxCanvasWidth = panel.canvas.width
    }
  }

  const width = Math.max(LABEL_GUTTER_PX, LABEL_GUTTER_PX + maxCanvasWidth)
  let height = TITLE_BAND_PX
  for (const panel of panels) {
    height += panel.canvas.height
  }
  height += gapPx * Math.max(0, panels.length - 1)

  const out = document.createElement('canvas')
  out.width = width
  out.height = height
  const ctx = out.getContext('2d')
  if (!ctx) {
    return out
  }

  const theme = readChartTheme()
  ctx.fillStyle = theme.card
  ctx.fillRect(0, 0, width, height)

  // Bandeau titre global.
  ctx.fillStyle = theme.foreground
  ctx.font = '13px system-ui, sans-serif'
  ctx.textBaseline = 'middle'
  ctx.fillText(truncate(opts.title), TEXT_X_PX, TITLE_BAND_PX / 2)

  let y = TITLE_BAND_PX
  for (const panel of panels) {
    // Libellé du canal dans la gouttière, centré verticalement sur son canvas.
    ctx.fillStyle = panel.color
    ctx.fillText(truncate(panel.label), TEXT_X_PX, y + panel.canvas.height / 2)
    ctx.drawImage(panel.canvas, LABEL_GUTTER_PX, y)
    y += panel.canvas.height + gapPx
  }

  return out
}

/**
 * Déclenche le téléchargement navigateur de `canvas` en PNG sous `filename`.
 * Isolée de {@link composePanels} pour être testable sans composition. Ne
 * fait rien si le navigateur ne produit pas de blob (jsdom sans `canvas`).
 */
export function downloadCanvas(canvas: HTMLCanvasElement, filename: string): void {
  canvas.toBlob((blob) => {
    if (!blob) {
      return
    }
    const url = URL.createObjectURL(blob)
    const anchor = document.createElement('a')
    anchor.href = url
    anchor.download = filename
    document.body.appendChild(anchor)
    anchor.click()
    anchor.remove()
    URL.revokeObjectURL(url)
  }, 'image/png')
}
