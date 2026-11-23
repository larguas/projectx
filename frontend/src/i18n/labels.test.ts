import { describe, expect, it } from 'vitest'

import { en } from './en'
import { fr } from './fr'

/**
 * Règle scientifique non négociable (AGENTS.md) : la fatigue est toujours un
 * INDICATEUR INDIRECT. « Fatigue mesurée » / "measured fatigue" sont interdits
 * dans tous les libellés — ce test lit les fichiers de traduction et échoue si
 * l'une des formules interdites y apparaît (quel que soit le contexte).
 */

const FORBIDDEN_PHRASES = ['fatigue mesurée', 'measured fatigue'] as const

function collectStrings(node: unknown, out: string[] = []): string[] {
  if (typeof node === 'string') {
    out.push(node)
  } else if (Array.isArray(node)) {
    for (const item of node) collectStrings(item, out)
  } else if (node !== null && typeof node === 'object') {
    for (const value of Object.values(node as Record<string, unknown>)) collectStrings(value, out)
  }
  return out
}

describe('libellés i18n — règle « fatigue = indicateur indirect »', () => {
  it.each([
    ['fr', fr.translation],
    ['en', en.translation],
  ] as const)(
    '%s : aucune formule interdite (%s)',
    (locale, dictionary) => {
      const offenders: string[] = []
      for (const phrase of FORBIDDEN_PHRASES) {
        for (const value of collectStrings(dictionary)) {
          if (value.toLowerCase().includes(phrase)) offenders.push(value)
        }
      }
      expect(offenders, `${locale} : libellés interdits trouvés\n${offenders.join('\n')}`).toEqual([])
    },
  )

  it('fr : le résumé de la carte fatigue rappelle explicitement « indicateur indirect »', () => {
    const summary = fr.translation.insights.cards.fatigue.summary
    expect(summary.toLowerCase()).toContain('indicateur indirect')
  })

  it('en : the fatigue card summary explicitly says "indirect indicator"', () => {
    const summary = en.translation.insights.cards.fatigue.summary
    expect(summary.toLowerCase()).toContain('indirect indicator')
  })
})
