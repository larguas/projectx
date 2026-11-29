import { describe, expect, it } from 'vitest'

import type { components } from '@/api/schema'

import type { AthleteProfile } from './athleteApi'
import { athleteDisplayName } from './athleteDisplay'

/** Référence compacte renvoyée dans les listes de séances. */
type SessionsAthleteReference = components['schemas']['SessionsAthleteReference']

const ID = '11111111-2222-4333-8444-555555555555'

function profile(overrides: Partial<AthleteProfile> = {}): AthleteProfile {
  return {
    id: ID,
    email: null,
    display_name: null,
    date_of_birth: '1990-01-01',
    created_at: '2026-01-01T00:00:00Z',
    updated_at: '2026-01-01T00:00:00Z',
    photo: null,
    ...overrides,
  }
}

describe('athleteDisplayName (F07)', () => {
  it('préfère display_name au sport', () => {
    expect(athleteDisplayName(profile({ display_name: 'Marie Dupont', sport: 'cyclisme' }))).toBe(
      'Marie Dupont',
    )
  })

  it('nettoie les espaces en bordure de display_name (espaces multiples)', () => {
    expect(
      athleteDisplayName(profile({ display_name: '   Marie  Dupont  ', sport: 'cyclisme' })),
    ).toBe('Marie  Dupont')
  })

  it('retombe sur le sport quand display_name est null', () => {
    expect(athleteDisplayName(profile({ sport: 'cyclisme' }))).toBe('cyclisme')
  })

  it('retombe sur le sport quand display_name ne contient que des espaces', () => {
    expect(athleteDisplayName(profile({ display_name: '   ', sport: 'cyclisme' }))).toBe('cyclisme')
  })

  it('retombe sur l’ID tronqué sans nom ni sport', () => {
    expect(athleteDisplayName(profile())).toBe(`#${ID.slice(0, 8)}`)
    expect(athleteDisplayName(profile({ display_name: '   ', sport: '   ' }))).toBe(
      `#${ID.slice(0, 8)}`,
    )
  })

  it('accepte une référence compacte { id, sport, display_name }', () => {
    const ref: SessionsAthleteReference = {
      id: ID,
      sport: 'cyclisme',
      display_name: 'Marie Dupont',
    }
    expect(athleteDisplayName(ref)).toBe('Marie Dupont')

    const emptySport: SessionsAthleteReference = { id: ID, sport: '', display_name: null }
    expect(athleteDisplayName(emptySport)).toBe(`#${ID.slice(0, 8)}`)

    // Référence sans nom (le backend peut la renvoyer sans display_name).
    const bare: SessionsAthleteReference = { id: ID, sport: 'cyclisme', display_name: null }
    expect(athleteDisplayName(bare)).toBe('cyclisme')
  })
})
