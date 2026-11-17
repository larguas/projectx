import { describe, expect, it } from 'vitest'

import {
  csvCell,
  formatDurationS,
  formatMetricDisplay,
  formatRatioPercent,
  formatRunDate,
} from './format'

describe('formatMetricDisplay', () => {
  it('formate avec le séparateur décimal localisé et plafonne les décimales', () => {
    expect(formatMetricDisplay(987.6, 'fr', 1)).toBe('987,6')
    expect(formatMetricDisplay(3.14159, 'fr', 2)).toBe('3,14')
    expect(formatMetricDisplay(12345.4, 'en', 0)).toBe('12,345')
  })

  it('sépare les milliers (espace insécable en fr)', () => {
    expect(formatMetricDisplay(1234.567, 'fr', 1)).toMatch(/^1[\u202f ]234,6$/)
  })

  it('affiche « — » pour une valeur absente ou non finie', () => {
    expect(formatMetricDisplay(null, 'fr', 1)).toBe('—')
    expect(formatMetricDisplay(undefined, 'fr', 1)).toBe('—')
    expect(formatMetricDisplay(Number.NaN, 'fr', 1)).toBe('—')
  })
})

describe('formatDurationS', () => {
  it('formate en mm:ss (h:mm:ss au-delà d’une heure)', () => {
    expect(formatDurationS(0)).toBe('00:00')
    expect(formatDurationS(59)).toBe('00:59')
    expect(formatDurationS(75)).toBe('01:15')
    expect(formatDurationS(3671)).toBe('1:01:11')
  })

  it('affiche « — » pour une durée invalide', () => {
    expect(formatDurationS(-1)).toBe('—')
    expect(formatDurationS(Number.NaN)).toBe('—')
  })
})

describe('formatRatioPercent', () => {
  it('convertit le rapport 0–1 en pourcentage entier localisé', () => {
    expect(formatRatioPercent(0.42, 'fr')).toBe('42')
    expect(formatRatioPercent(0.996, 'fr')).toBe('100')
    expect(formatRatioPercent(Number.NaN, 'fr')).toBe('—')
  })
})

describe('formatRunDate', () => {
  it('formate la date locale du run (style moyen + heure courte)', () => {
    const label = formatRunDate('2026-11-17T07:55:00Z', 'fr')
    expect(label).toContain('17 nov. 2026')
  })

  it('renvoie la valeur brute si elle n’est pas une date valide', () => {
    expect(formatRunDate('pas-une-date', 'fr')).toBe('pas-une-date')
  })
})

describe('csvCell', () => {
  it('laisse passer une cellule simple', () => {
    expect(csvCell('abc')).toBe('abc')
  })

  it('protège virgules, points-virgules, guillemets et retours à la ligne', () => {
    expect(csvCell('a,b')).toBe('"a,b"')
    expect(csvCell('a;b')).toBe('"a;b"')
    expect(csvCell('a"b')).toBe('"a""b"')
    expect(csvCell('l1\nl2')).toBe('"l1\nl2"')
  })
})
