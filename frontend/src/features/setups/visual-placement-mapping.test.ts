import { describe, expect, it } from 'vitest'

import {
  NON_PLACEABLE_SLUGS,
  PLACEMENT_ZONES,
  athleteSideForClick,
  nextChannelId,
  positionPart,
  screenSideForAthleteSide,
  zoneFor,
  zonesForView,
} from './visual-placement-mapping'

describe('visual-placement-mapping', () => {
  it('mapping zone ↔ slug par vue : zone plaçable ou null', () => {
    const biceps = zoneFor('front', 'biceps')
    expect(biceps).not.toBeNull()
    expect(biceps?.defaultMuscleCode).toBe('biceps_brachii')
    expect(biceps?.groupCode).toBe('upper_arm')

    // Le biceps n'existe qu'en face avant ; le hamstring qu'en face arrière.
    expect(zoneFor('back', 'biceps')).toBeNull()
    expect(zoneFor('front', 'hamstring')).toBeNull()
    expect(zoneFor('back', 'hamstring')?.defaultMuscleCode).toBe('biceps_femoris')

    // Zones sans muscle plaçable (tête, genoux…) : jamais mappées.
    expect(zoneFor('front', 'head')).toBeNull()
    expect(zoneFor('back', 'knees')).toBeNull()
  })

  it('zones par vue : chaque zone porte un muscle par défaut et un groupe connus', () => {
    const front = zonesForView('front')
    const back = zonesForView('back')
    expect(front.length).toBeGreaterThan(5)
    expect(back.length).toBeGreaterThan(5)

    // Aucun slug non plaçable ne doit être proposé comme zone.
    for (const zone of [...front, ...back]) {
      expect(NON_PLACEABLE_SLUGS).not.toContain(zone.slug)
      expect(zone.defaultMuscleCode).not.toBe('')
    }
  })

  it('côté athlète : la vue face inverse la gauche de l’écran', () => {
    // Face avant : moitié gauche de l'écran = côté DROIT du sportif.
    expect(athleteSideForClick('front', 0.2)).toBe('right')
    expect(athleteSideForClick('front', 0.8)).toBe('left')
    // Face arrière : concordance écran ↔ athlète.
    expect(athleteSideForClick('back', 0.2)).toBe('left')
    expect(athleteSideForClick('back', 0.8)).toBe('right')
  })

  it('côté écran ↔ côté athlète (centroïdes)', () => {
    expect(screenSideForAthleteSide('front', 'left')).toBe('right')
    expect(screenSideForAthleteSide('front', 'right')).toBe('left')
    expect(screenSideForAthleteSide('back', 'left')).toBe('left')
    expect(screenSideForAthleteSide('back', 'right')).toBe('right')
  })

  it('tiercelles verticales : haut / médian / bas', () => {
    expect(positionPart(0.1)).toBe('top')
    expect(positionPart(0.32)).toBe('top')
    expect(positionPart(0.4)).toBe('middle')
    expect(positionPart(0.66)).toBe('middle')
    expect(positionPart(0.8)).toBe('bottom')
  })

  it('numéro de canal : plus petit libre par capteur', () => {
    expect(nextChannelId([], '')).toBe(1)
    expect(
      nextChannelId(
        [
          { device: 'd1', channelId: 1 },
          { device: 'd1', channelId: 2 },
          { device: '', channelId: 1 },
        ],
        'd1',
      ),
    ).toBe(3)
    // Les canaux sans capteur précis se suivent indépendamment.
    expect(
      nextChannelId(
        [
          { device: 'd1', channelId: 1 },
          { device: '', channelId: 1 },
        ],
        '',
      ),
    ).toBe(2)
  })

  it('le catalogue de zones ne contient pas de doublon (vue, slug)', () => {
    const keys = PLACEMENT_ZONES.map((zone) => `${zone.view}:${zone.slug}`)
    expect(new Set(keys).size).toBe(keys.length)
  })
})
