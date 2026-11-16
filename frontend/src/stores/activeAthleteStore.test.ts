import { beforeEach, describe, expect, it } from 'vitest'

import { useActiveAthleteStore, validateActiveAthlete } from './activeAthleteStore'

const ATHLETE_A = '11111111-1111-4111-8111-111111111111'
const ATHLETE_B = '22222222-2222-4222-8222-222222222222'

describe('store de l’athlète actif', () => {
  beforeEach(() => {
    useActiveAthleteStore.setState({ activeAthleteId: null })
  })

  it('démarre sur le propre profil (null)', () => {
    expect(useActiveAthleteStore.getState().activeAthleteId).toBeNull()
  })

  it('retient l’athlète sélectionné et le persiste', () => {
    useActiveAthleteStore.getState().setActiveAthlete(ATHLETE_A)

    expect(useActiveAthleteStore.getState().activeAthleteId).toBe(ATHLETE_A)
    expect(window.localStorage.getItem('active-athlete')).toContain(ATHLETE_A)
  })

  describe('validateActiveAthlete', () => {
    it('conserve l’athlète s’il est toujours autorisé', () => {
      useActiveAthleteStore.getState().setActiveAthlete(ATHLETE_A)

      expect(validateActiveAthlete([ATHLETE_A, ATHLETE_B])).toBe(true)
      expect(useActiveAthleteStore.getState().activeAthleteId).toBe(ATHLETE_A)
    })

    it('retourne sur soi si l’athlète n’est plus autorisé', () => {
      useActiveAthleteStore.getState().setActiveAthlete(ATHLETE_A)

      expect(validateActiveAthlete([ATHLETE_B])).toBe(false)
      expect(useActiveAthleteStore.getState().activeAthleteId).toBeNull()
    })

    it('ne fait rien quand on est déjà sur soi', () => {
      expect(validateActiveAthlete([])).toBe(true)
      expect(useActiveAthleteStore.getState().activeAthleteId).toBeNull()
    })
  })
})
