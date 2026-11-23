/**
 * F13 — Tests du mapping synthèse backend → types d'affichage (fonctions pures).
 */

import { describe, expect, it } from 'vitest'

import type { components } from '@/api/schema'

import { toMuscleGroups, toMuscles, topBalanceMuscles } from './summary-mapping'
import type { DashboardMuscle } from './types'

type Schemas = components['schemas']

function group(
  overrides: Partial<Schemas['AthleteSummaryMuscleGroup']> = {},
): Schemas['AthleteSummaryMuscleGroup'] {
  return {
    code: 'thigh',
    name: 'Cuisse',
    body_region: 'lower_limb',
    value: 42.5,
    session_count: 8,
    trend: [],
    ...overrides,
  }
}

function muscle(
  overrides: Partial<Schemas['AthleteSummaryMuscle']> = {},
): Schemas['AthleteSummaryMuscle'] {
  return {
    code: 'vastus_lateralis',
    name: 'Vaste latéral',
    group_code: 'thigh',
    group_name: 'Cuisse',
    body_region: 'lower_limb',
    value: 40,
    sides: { left: 45.2, right: 38.1 },
    asymmetry_pct: 15.7,
    ...overrides,
  }
}

describe('toMuscleGroups', () => {
  it('copie les champs et réduit la tendance à (date, value)', () => {
    const mapped = toMuscleGroups([
      group({
        trend: [
          { session_id: 'aaaa-1', date: '2026-10-01T08:00:00Z', value: 40 },
          { session_id: 'bbbb-2', date: '2026-10-05T08:00:00Z', value: 55.5 },
        ],
      }),
    ])
    expect(mapped).toEqual([
      {
        code: 'thigh',
        name: 'Cuisse',
        body_region: 'lower_limb',
        value: 42.5,
        session_count: 8,
        trend: [
          { date: '2026-10-01T08:00:00Z', value: 40 },
          { date: '2026-10-05T08:00:00Z', value: 55.5 },
        ],
      },
    ])
  })

  it('conserve une région inattendue telle quelle (le schéma génère un string)', () => {
    const mapped = toMuscleGroups([group({ body_region: 'core' })])
    expect(mapped[0]?.body_region).toBe('core')
  })
})

describe('toMuscles', () => {
  it('copie les champs, y compris un côté manquant (asymétrie null)', () => {
    const mapped = toMuscles([muscle({ sides: { left: 20.1, right: null }, asymmetry_pct: null })])
    expect(mapped).toEqual([
      {
        code: 'vastus_lateralis',
        name: 'Vaste latéral',
        group_code: 'thigh',
        group_name: 'Cuisse',
        body_region: 'lower_limb',
        value: 40,
        sides: { left: 20.1, right: null },
        asymmetry_pct: null,
      },
    ])
  })
})

describe('topBalanceMuscles', () => {
  function displayMuscle(overrides: Partial<DashboardMuscle> & { code: string }): DashboardMuscle {
    return {
      name: overrides.code,
      group_code: 'thigh',
      group_name: 'Cuisse',
      body_region: 'lower_limb',
      value: 0,
      sides: { left: null, right: null },
      asymmetry_pct: null,
      ...overrides,
    }
  }

  it('prend le top 3 par asymétrie décroissante quand des asymétries existent', () => {
    const mapped = toMuscles([
      muscle({ code: 'a', value: 90, sides: { left: 10, right: 9 }, asymmetry_pct: 10 }),
      muscle({ code: 'b', value: 20, sides: { left: 10, right: 4 }, asymmetry_pct: 60 }),
      muscle({ code: 'c', value: 50, sides: { left: 10, right: 7 }, asymmetry_pct: 30 }),
      muscle({ code: 'd', value: 80, sides: { left: 10, right: 2 }, asymmetry_pct: 80 }),
    ])
    expect(topBalanceMuscles(mapped).map((m) => m.code)).toEqual(['d', 'b', 'c'])
  })

  it('exclut les muscles sans asymétrie quand d’autres en ont', () => {
    const mapped = toMuscles([
      muscle({ code: 'a', sides: { left: null, right: null }, asymmetry_pct: null }),
      muscle({ code: 'b', value: 10, sides: { left: 5, right: 4 }, asymmetry_pct: 20 }),
    ])
    expect(topBalanceMuscles(mapped).map((m) => m.code)).toEqual(['b'])
  })

  it('tombe sur le tri par value quand toutes les asymétries sont nulles', () => {
    const muscles = [
      displayMuscle({ code: 'low', value: 10 }),
      displayMuscle({ code: 'high', value: 90 }),
      displayMuscle({ code: 'mid', value: 50 }),
    ]
    expect(topBalanceMuscles(muscles).map((m) => m.code)).toEqual(['high', 'mid', 'low'])
  })

  it('limite au nombre demandé et gère la liste vide', () => {
    const muscles = [
      displayMuscle({ code: 'a', asymmetry_pct: 10 }),
      displayMuscle({ code: 'b', asymmetry_pct: 20 }),
      displayMuscle({ code: 'c', asymmetry_pct: 30 }),
    ]
    expect(topBalanceMuscles(muscles, 2).map((m) => m.code)).toEqual(['c', 'b'])
    expect(topBalanceMuscles([])).toEqual([])
  })
})
