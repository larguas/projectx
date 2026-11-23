import { readFileSync } from 'node:fs'
import path from 'node:path'

import { describe, expect, it } from 'vitest'

/**
 * Contrastes WCAG des tokens (F03) — AA 4,5:1 pour le texte courant.
 * Les valeurs sont lues dans tokens.css : si un token passe sous le seuil,
 * le test échoue et indique la paire concernée.
 */

const AA_TEXT = 4.5
/** Seuil « composant UI » (3:1) — compromis assumé du bouton destructif sombre. */
const AA_UI_COMPONENT = 3.0

/** Extrait le corps d'un bloc CSS dont l'opener est `selector` (première occurrence). */
function parseBlock(css: string, selector: string): string {
  const start = css.indexOf(selector)
  if (start === -1) throw new Error(`Bloc CSS introuvable : ${selector}`)
  const open = css.indexOf('{', start)
  let depth = 0
  for (let i = open; i < css.length; i += 1) {
    if (css[i] === '{') depth += 1
    else if (css[i] === '}') {
      depth -= 1
      if (depth === 0) return css.slice(open + 1, i)
    }
  }
  throw new Error(`Bloc CSS non fermé : ${selector}`)
}

function token(block: string, name: string): string {
  const match = block.match(new RegExp(`--${name}:\\s*([^;]+);`))
  if (!match) throw new Error(`Token introuvable : --${name}`)
  return match[1].trim()
}

function hexToRgb(hex: string): [number, number, number] {
  const value = hex.replace('#', '')
  return [
    parseInt(value.slice(0, 2), 16),
    parseInt(value.slice(2, 4), 16),
    parseInt(value.slice(4, 6), 16),
  ]
}

/** Luminance relative WCAG (https://www.w3.org/TR/WCAG21/#dfn-relative-luminance). */
function luminance(hex: string): number {
  const [r, g, b] = hexToRgb(hex).map((channel) => {
    const c = channel / 255
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
  })
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

/** Ratio de contraste WCAG entre deux couleurs (>= 1). */
function contrast(foreground: string, background: string): number {
  const [l1, l2] = [luminance(foreground), luminance(background)].sort((a, b) => b - a)
  return (l1 + 0.05) / (l2 + 0.05)
}

/** Teinte « couleur à 10 % sur fond » des badges sémantiques (bg-color/10). */
function tintOver(color: string, background: string, alpha = 0.1): string {
  const fg = hexToRgb(color)
  const bg = hexToRgb(background)
  const blended = fg.map((channel, index) => Math.round(channel * alpha + bg[index] * (1 - alpha)))
  return `#${blended.map((channel) => channel.toString(16).padStart(2, '0')).join('')}`
}

const css = readFileSync(path.join(__dirname, 'tokens.css'), 'utf8')
const light = parseBlock(css, ':root {')
const dark = parseBlock(css, ":root[data-theme='dark'] {")

describe('contrastes AA — thème clair', () => {
  const pairs: Array<[string, string]> = [
    ['foreground', 'background'],
    ['muted-foreground', 'background'],
    ['primary-foreground', 'primary'],
    ['destructive-foreground', 'destructive'],
    // Liens posés sur le fond de page et sur la carte (pages d'auth).
    ['link', 'background'],
    ['link', 'card'],
    ['success', 'background'],
    ['warning', 'background'],
  ]

  for (const [fg, bg] of pairs) {
    it(`${fg} sur ${bg} ≥ ${AA_TEXT}:1`, () => {
      const ratio = contrast(token(light, fg), token(light, bg))
      expect(ratio, `${fg}/${bg} = ${ratio.toFixed(2)}`).toBeGreaterThanOrEqual(AA_TEXT)
    })
  }

  // Les badges sémantiques posent leur texte sur une teinte /10 du fond de page.
  for (const semantic of ['success', 'warning', 'destructive']) {
    it(`badge ${semantic} (texte sur teinte /10) ≥ ${AA_TEXT}:1`, () => {
      const ratio = contrast(
        token(light, semantic),
        tintOver(token(light, semantic), token(light, 'background')),
      )
      expect(ratio, `badge ${semantic} = ${ratio.toFixed(2)}`).toBeGreaterThanOrEqual(AA_TEXT)
    })
  }
})

describe('contrastes AA — thème sombre', () => {
  const pairs: Array<[string, string]> = [
    ['foreground', 'background'],
    ['muted-foreground', 'background'],
    ['primary-foreground', 'primary'],
    // Liens posés sur le fond de page et sur la carte (pages d'auth).
    ['link', 'background'],
    ['link', 'card'],
    ['success', 'background'],
    ['warning', 'background'],
  ]

  for (const [fg, bg] of pairs) {
    it(`${fg} sur ${bg} ≥ ${AA_TEXT}:1`, () => {
      const ratio = contrast(token(dark, fg), token(dark, bg))
      expect(ratio, `${fg}/${bg} = ${ratio.toFixed(2)}`).toBeGreaterThanOrEqual(AA_TEXT)
    })
  }

  it('bouton destructif (blanc sur #ff453a) ≥ 3:1 — compromis documenté', () => {
    const ratio = contrast(token(dark, 'destructive-foreground'), token(dark, 'destructive'))
    expect(ratio, `destructive sombre = ${ratio.toFixed(2)}`).toBeGreaterThanOrEqual(
      AA_UI_COMPONENT,
    )
    // Garde-fou : le couple reste sous AA texte (compromis assumé du style Apple) ;
    // si la valeur change, il faut repasser ce seuil en revue.
    expect(ratio).toBeLessThan(AA_TEXT)
  })

  for (const semantic of ['success', 'warning']) {
    it(`badge ${semantic} (texte sur teinte /10) ≥ ${AA_TEXT}:1`, () => {
      const ratio = contrast(
        token(dark, semantic),
        tintOver(token(dark, semantic), token(dark, 'background')),
      )
      expect(ratio, `badge ${semantic} = ${ratio.toFixed(2)}`).toBeGreaterThanOrEqual(AA_TEXT)
    })
  }

  // Badge destructif sombre : le texte passe par --destructive-badge (blanc), car
  // #ff453a ne fait pas AA sur sa teinte /10 posée sur une carte. La surface la
  // plus défavorable est vérifiée en premier (carte, puis fond de page).
  for (const surface of ['card', 'background']) {
    it(`badge destructive sombre (texte sur teinte /10 de ${surface}) ≥ ${AA_TEXT}:1`, () => {
      const ratio = contrast(
        token(dark, 'destructive-badge'),
        tintOver(token(dark, 'destructive'), token(dark, surface)),
      )
      expect(
        ratio,
        `badge destructive sombre sur ${surface} = ${ratio.toFixed(2)}`,
      ).toBeGreaterThanOrEqual(AA_TEXT)
    })
  }
})

describe('contrastes AA — sections inversées de la vitrine (F04)', () => {
  // Les tokens « inverse » sont constants (mêmes valeurs dans les deux thèmes,
  // cf. bloc :root de tokens.css) : on les vérifie une seule fois.
  const pairs: Array<[string, string]> = [
    ['inverse-foreground', 'inverse-surface'],
    ['inverse-foreground', 'inverse-tile'],
    ['inverse-muted', 'inverse-tile'],
    ['inverse-accent', 'inverse-tile'],
    ['inverse-accent', 'inverse-surface'],
  ]

  for (const [fg, bg] of pairs) {
    it(`${fg} sur ${bg} ≥ ${AA_TEXT}:1`, () => {
      const ratio = contrast(token(light, fg), token(light, bg))
      expect(ratio, `${fg}/${bg} = ${ratio.toFixed(2)}`).toBeGreaterThanOrEqual(AA_TEXT)
    })
  }
})
