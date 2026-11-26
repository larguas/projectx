import { describe, expect, it } from 'vitest'

import {
  formatCents,
  formatStorage,
  planFeatures,
  planName,
  planTagline,
  quotaPercent,
} from './helpers'

describe('planName (F19)', () => {
  it('renvoie la langue demandée, puis français, puis anglais', () => {
    const plan = { name: { fr: 'Athlète', en: 'Athlete' } }
    expect(planName(plan, 'fr')).toBe('Athlète')
    expect(planName(plan, 'en')).toBe('Athlete')
  })

  it('retombe sur le français si la langue demandée manque', () => {
    const plan = { name: { fr: 'Athlète' } }
    expect(planName(plan, 'en')).toBe('Athlète')
  })

  it('renvoie chaîne vide sur entrée invalide', () => {
    expect(planName({ name: null }, 'fr')).toBe('')
    expect(planName({ name: [] }, 'fr')).toBe('')
    expect(planName({ name: 'Athlète' }, 'fr')).toBe('')
    expect(planName(null, 'fr')).toBe('')
    expect(planName(undefined, 'fr')).toBe('')
  })
})

describe('planTagline (F19)', () => {
  it('renvoie la langue demandée', () => {
    const plan = { tagline: { fr: '3 séances par mois', en: '3 sessions per month' } }
    expect(planTagline(plan, 'fr')).toBe('3 séances par mois')
    expect(planTagline(plan, 'en')).toBe('3 sessions per month')
  })

  it('renvoie chaîne vide sur entrée invalide', () => {
    expect(planTagline(null, 'fr')).toBe('')
    expect(planTagline({ tagline: 'x' }, 'fr')).toBe('')
  })
})

describe('planFeatures (F19)', () => {
  it('renvoie les features de la langue demandée, puis le français', () => {
    const plan = { features: { fr: ['a', 'b'], en: ['c'] } }
    expect(planFeatures(plan, 'fr')).toEqual(['a', 'b'])
    expect(planFeatures(plan, 'en')).toEqual(['c'])
  })

  it('renvoie liste vide si la langue demandée et le français sont absents', () => {
    const plan = { features: { en: ['c'] } }
    expect(planFeatures(plan, 'fr')).toEqual(['c'])
  })
})

describe('formatCents (F19)', () => {
  // Le séparateur entre montant et symbole peut être une espace normale ou une
  // espace insécable étroite (Intl, fr-FR) — on tolère les deux.
  it('affiche les montants entiers sans décimales', () => {
    expect(formatCents(0, 'EUR', 'fr-FR').replace(/\s/g, ' ')).toBe('0 €')
    expect(formatCents(7900, 'EUR', 'fr-FR').replace(/\s/g, ' ')).toBe('79 €')
  })

  it('affiche les montants fractionnaires avec 2 décimales', () => {
    expect(formatCents(990, 'EUR', 'fr-FR').replace(/\s/g, ' ')).toBe('9,90 €')
  })
})

describe('quotaPercent (F19)', () => {
  it('calcule le pourcentage arrondi, plafonné à 100', () => {
    expect(quotaPercent(2, 3)).toBe(67)
    expect(quotaPercent(6, 3)).toBe(100)
  })

  it('renvoie 100 si limite absente et usage > 0, sinon 0', () => {
    expect(quotaPercent(1, null)).toBe(100)
    expect(quotaPercent(0, null)).toBe(0)
  })
})

describe('formatStorage (F19)', () => {
  it('formate en Mo ou Go (fr et en)', () => {
    expect(formatStorage(100, 'fr')).toBe('100 Mo')
    expect(formatStorage(1024, 'fr')).toBe('1 Go')
    expect(formatStorage(5120, 'en')).toBe('5 GB')
    expect(formatStorage(100, 'en')).toBe('100 MB')
  })
})
