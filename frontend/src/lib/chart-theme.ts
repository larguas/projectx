import { useEffect, useState } from 'react'
import type uPlot from 'uplot'

/**
 * Thème de graphiques lié aux tokens (F03) — Recharts et uPlot.
 *
 * Recharts (SVG) et uPlot (canvas) ont besoin de couleurs *résolues* :
 * `var(--chart-1)` ne fonctionne ni dans un attribut SVG présentatif, ni sur
 * un canvas. On lit donc le style calculé de <html>, qui reflète le thème
 * actif (`data-theme`), et on relit les tokens à chaque bascule de thème.
 */

export interface ChartTheme {
  /** Palette catégorielle (14 teintes) — une série par teinte, ordre stable. */
  categorical: string[]
  /** Palette séquentielle (5 intensités). */
  sequential: string[]
  /** Grille quasi invisible (`--chart-grid`). */
  grid: string
  /** Fond translucide des infobulles (`--chart-tooltip`). */
  tooltipBackground: string
  /** Texte principal (axes, libellés d'infobulle). */
  foreground: string
  /** Texte secondaire. */
  mutedForeground: string
  /** Lignes fines / bordures. */
  border: string
  /** Surface des cartes (points du curseur, pastilles…). */
  card: string
  /** Pile de polices du token `--font-sans`, espaces normalisés. */
  font: string
  /** Taille de référence du document en px (texte des axes). */
  baseFontSize: number
}

const CATEGORICAL_TOKENS = [
  '--chart-1',
  '--chart-2',
  '--chart-3',
  '--chart-4',
  '--chart-5',
  '--chart-6',
  '--chart-7',
  '--chart-8',
  '--chart-9',
  '--chart-10',
  '--chart-11',
  '--chart-12',
  '--chart-13',
  '--chart-14',
] as const

const SEQUENTIAL_TOKENS = ['--seq-1', '--seq-2', '--seq-3', '--seq-4', '--seq-5'] as const

function readToken(styles: CSSStyleDeclaration, name: string): string {
  return styles.getPropertyValue(name).replace(/\s+/g, ' ').trim()
}

/** Lit les tokens de graphiques depuis le style calculé de <html>. */
export function readChartTheme(): ChartTheme {
  const styles = getComputedStyle(document.documentElement)
  return {
    categorical: CATEGORICAL_TOKENS.map((token) => readToken(styles, token)),
    sequential: SEQUENTIAL_TOKENS.map((token) => readToken(styles, token)),
    grid: readToken(styles, '--chart-grid'),
    tooltipBackground: readToken(styles, '--chart-tooltip'),
    foreground: readToken(styles, '--foreground'),
    mutedForeground: readToken(styles, '--muted-foreground'),
    border: readToken(styles, '--border'),
    card: readToken(styles, '--card'),
    font: readToken(styles, '--font-sans') || 'system-ui, sans-serif',
    baseFontSize: parseFloat(getComputedStyle(document.documentElement).fontSize) || 16,
  }
}

/**
 * Thème de graphiques réactif : relit les tokens à chaque changement de
 * `data-theme` sur <html> (bascule utilisateur ou préférence système).
 */
export function useChartTheme(): ChartTheme {
  const [theme, setTheme] = useState<ChartTheme>(readChartTheme)

  useEffect(() => {
    const observer = new MutationObserver(() => setTheme(readChartTheme()))
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['data-theme'],
    })
    return () => observer.disconnect()
  }, [])

  return theme
}

/** Taille (px) du texte des graphiques : 0,75 × la taille de référence. */
export function chartAxisFontSize(theme: ChartTheme): number {
  return Math.max(10, Math.round(theme.baseFontSize * 0.75))
}

/**
 * Dérive une couleur à alpha donné depuis une couleur résolue (hex `#rgb`/
 * `#rrggbb` ou `rgb()/rgba()`). Couleurs illisibles → renvoyée telle quelle.
 * (Canvas : `var(--…)` n'y fonctionne pas.)
 */
export function withAlpha(color: string, alpha: number): string {
  const hex = color.match(/^#([0-9a-f]{3}|[0-9a-f]{6})$/i)
  if (hex) {
    let h = hex[1]
    if (h.length === 3)
      h = h
        .split('')
        .map((c) => c + c)
        .join('')
    return `rgba(${parseInt(h.slice(0, 2), 16)}, ${parseInt(h.slice(2, 4), 16)}, ${parseInt(
      h.slice(4, 6),
      16,
    )}, ${alpha})`
  }
  const rgb = color.match(/^rgba?\(([^)]+)\)$/)
  if (rgb) {
    const parts = rgb[1].split(/[\s,/]+/).filter(Boolean)
    if (parts.length >= 3) {
      return `rgba(${parts[0]}, ${parts[1]}, ${parts[2]}, ${alpha})`
    }
  }
  return color
}

/** Police canvas pour les axes uPlot (taille + pile du token). */
export function chartAxisFont(theme: ChartTheme): string {
  return `${chartAxisFontSize(theme)}px ${theme.font}`
}

/**
 * Options de base d'un graphique uPlot thématisé : axes fins, grille quasi
 * invisible, curseur discret. Les couleurs des séries s'ajoutent via
 * `uplotSeriesColors` (uPlot n'a pas de palette globale).
 */
export function uplotBaseOptions(theme: ChartTheme): Partial<uPlot.Options> {
  return {
    pxAlign: true,
    axes: [
      {
        // Axe x (bas) : ligne fine, sans grille ni graduations.
        stroke: theme.border,
        font: chartAxisFont(theme),
        ticks: { show: false },
        grid: { show: false },
      },
      {
        // Axe y (gauche) : valeurs + grille quasi invisible.
        stroke: theme.border,
        font: chartAxisFont(theme),
        ticks: { show: true, size: 4, stroke: theme.grid, width: 1 },
        grid: { show: true, stroke: theme.grid, width: 1 },
      },
    ],
    cursor: {
      // uPlot 1.6.x : `drag` est un objet (pas un booléen) ; on désactive les deux axes.
      drag: { x: false, y: false },
      points: {
        show: true,
        size: 6,
        width: 2,
        stroke: theme.categorical[0],
        fill: theme.card,
      },
    },
    legend: { show: true, live: true },
  }
}

/**
 * Couleurs des séries uPlot (stroke/fill), palette catégorielle depuis les
 * tokens. La série 0 (axe x) n'est pas tracée ; l'appelant ajoute les
 * libellés (`label`) via i18n.
 */
export function uplotSeriesColors(theme: ChartTheme, seriesCount: number): uPlot.Series[] {
  return Array.from({ length: seriesCount + 1 }, (_, index) =>
    index === 0
      ? { stroke: 'transparent', fill: 'transparent' }
      : {
          stroke: theme.categorical[(index - 1) % theme.categorical.length],
          fill: 'transparent',
        },
  )
}
