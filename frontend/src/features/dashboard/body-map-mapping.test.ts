/**
 * F13 — Tests du mapping pur groupes ↔ slugs (schéma anatomique).
 *
 * L'exhaustivité des allers-retours est vérifiée sur les 10 groupes et les
 * deux vues : chaque slug d'un groupe renvoie vers ce groupe dans sa vue, et
 * aucun slug n'est partagé par deux groupes dans une même vue.
 */

import { describe, expect, it } from 'vitest'

import {
  GROUP_SLUGS,
  MUSCLE_GROUP_CODES,
  buildBodyPartData,
  groupForSlugInView,
  intensityIndex,
  measuredSides,
  slugsForGroup,
  trendDirection,
  type BodyMapView,
} from './body-map-mapping'

const VIEWS: readonly BodyMapView[] = ['front', 'back']

describe('mapping groupes ↔ slugs', () => {
  it('impose le mapping exact (les 10 groupes, par vue)', () => {
    expect(GROUP_SLUGS).toEqual({
      chest: { front: ['chest'], back: [] },
      shoulder: { front: ['deltoids'], back: ['deltoids'] },
      upper_arm: { front: ['biceps'], back: ['triceps'] },
      forearm: { front: ['forearm'], back: [] },
      back: { front: [], back: ['upper-back', 'lower-back', 'trapezius'] },
      abdomen: { front: ['abs', 'obliques'], back: [] },
      glutes: { front: [], back: ['gluteal'] },
      thigh: { front: ['quadriceps'], back: ['hamstring'] },
      calf: { front: [], back: ['calves'] },
      shin: { front: ['tibialis'], back: [] },
    })
  })

  it('couvre exactement les 10 codes de groupes connus', () => {
    expect([...MUSCLE_GROUP_CODES].sort()).toEqual(
      [
        'abdomen',
        'back',
        'calf',
        'chest',
        'forearm',
        'glutes',
        'shin',
        'shoulder',
        'thigh',
        'upper_arm',
      ].sort(),
    )
  })

  it('aller-retour exhaustif : chaque slug d’un groupe renvoie vers ce groupe (les deux vues)', () => {
    for (const code of MUSCLE_GROUP_CODES) {
      for (const view of VIEWS) {
        const slugs = slugsForGroup(code, view)
        expect(slugs.length).toBe(GROUP_SLUGS[code][view].length)
        for (const slug of slugs) {
          expect(groupForSlugInView(view, slug), `${code} → ${slug} (${view})`).toBe(code)
        }
      }
    }
  })

  it('aucun slug n’est partagé par deux groupes dans une même vue', () => {
    for (const view of VIEWS) {
      const seen = new Map<string, string>()
      for (const code of MUSCLE_GROUP_CODES) {
        for (const slug of slugsForGroup(code, view)) {
          expect(seen.get(slug), `slug ${slug} doublé en vue ${view}`).toBeUndefined()
          seen.set(slug, code)
        }
      }
    }
  })

  it('mapping inverse : un slug absent de la vue ou non mappé renvoie null', () => {
    // `triceps` existe dans les deux assets mais n’est mappé qu’en dos (upper_arm).
    expect(groupForSlugInView('front', 'triceps')).toBeNull()
    expect(groupForSlugInView('back', 'triceps')).toBe('upper_arm')
    // Slugs des assets sans groupe associé.
    for (const slug of ['knees', 'hands', 'head', 'neck', 'adductors'] as const) {
      expect(groupForSlugInView('front', slug)).toBeNull()
      expect(groupForSlugInView('back', slug)).toBeNull()
    }
  })

  it('code inconnu : aucun slug (aucune valeur inventée)', () => {
    expect(slugsForGroup('unknown_group', 'front')).toEqual([])
    expect(slugsForGroup('unknown_group', 'back')).toEqual([])
  })
})

describe('intensityIndex', () => {
  it('renvoie null sans activité ou sans base', () => {
    expect(intensityIndex(0, 100)).toBeNull()
    expect(intensityIndex(-5, 100)).toBeNull()
    expect(intensityIndex(50, 0)).toBeNull()
    expect(intensityIndex(Number.NaN, 100)).toBeNull()
  })

  it('le groupe maximal est toujours au cran 5', () => {
    expect(intensityIndex(46.8, 46.8)).toBe(5)
    expect(intensityIndex(1, 1)).toBe(5)
  })

  it('répartit les valeurs intermédiaires sur les crans 1..5', () => {
    expect(intensityIndex(90, 100)).toBe(5) // ratio 0,9 → ceil(4,5) = 5
    expect(intensityIndex(80, 100)).toBe(4) // ratio 0,8 → ceil(4) = 4
    expect(intensityIndex(60, 100)).toBe(3)
    expect(intensityIndex(40, 100)).toBe(2)
    expect(intensityIndex(20, 100)).toBe(1)
    expect(intensityIndex(5, 100)).toBe(1) // ratio 0,05 → ceil(0,25) = 1
  })
})

describe('measuredSides', () => {
  const muscle = (group_code: string, left: number | null, right: number | null) => ({
    group_code,
    sides: { left, right },
  })

  it('les deux côtés mesurés → both', () => {
    expect(measuredSides([muscle('thigh', 52.3, 41.8)], 'thigh')).toBe('both')
    // Un côté manquant sur un muscle mais présent sur un autre du groupe.
    expect(
      measuredSides([muscle('glutes', 35.6, 31.2), muscle('glutes', null, 33.0)], 'glutes'),
    ).toBe('both')
  })

  it('un seul côté mesuré → ce côté', () => {
    expect(measuredSides([muscle('calf', 24.8, null)], 'calf')).toBe('left')
    expect(
      measuredSides([muscle('glutes', null, 33.0), muscle('glutes', null, 12.5)], 'glutes'),
    ).toBe('right')
  })

  it('aucune découpe connue (groupe absent ou côtés nuls) → none', () => {
    expect(measuredSides([muscle('calf', null, null)], 'calf')).toBe('none')
    expect(measuredSides([muscle('thigh', 52.3, 41.8)], 'calf')).toBe('none')
    expect(measuredSides([], 'thigh')).toBe('none')
  })
})

describe('buildBodyPartData', () => {
  const groups = [
    { code: 'thigh', value: 46.8 },
    { code: 'glutes', value: 33.4 },
    { code: 'calf', value: 21.9 },
  ]

  it('front : un seul slug par groupe présent dans la vue (quadriceps pour thigh)', () => {
    const entries = buildBodyPartData('front', groups, [])
    expect(entries).toEqual([{ slug: 'quadriceps', groupCode: 'thigh', intensity: 5 }])
  })

  it('back : hamstring (thigh), gluteal (glutes) et calves (calf), intensités par ratio', () => {
    const entries = buildBodyPartData('back', groups, [])
    expect(entries).toEqual([
      { slug: 'hamstring', groupCode: 'thigh', intensity: 5 },
      { slug: 'gluteal', groupCode: 'glutes', intensity: 4 }, // 33,4/46,8 = 0,71 → ceil(3,57) = 4
      { slug: 'calves', groupCode: 'calf', intensity: 3 }, // 21,9/46,8 = 0,47 → ceil(2,34) = 3
    ])
  })

  it('un seul côté mesuré : l’entrée porte ce côté (l’autre restera en defaultFill)', () => {
    const muscles = [
      { group_code: 'glutes', sides: { left: null, right: 33.0 } },
      { group_code: 'calf', sides: { left: 24.8, right: 19.1 } },
    ]
    const entries = buildBodyPartData('back', groups, muscles)
    expect(entries.find((entry) => entry.slug === 'gluteal')).toEqual({
      slug: 'gluteal',
      groupCode: 'glutes',
      intensity: 4,
      side: 'right',
    })
    expect(entries.find((entry) => entry.slug === 'calves')).not.toHaveProperty('side')
  })

  it('groupe sans donnée : pas d’entrée, sauf s’il est ciblé (active)', () => {
    const entries = buildBodyPartData('front', [{ code: 'chest', value: 0 }], [])
    expect(entries).toEqual([])

    const targeted = buildBodyPartData('front', [{ code: 'chest', value: 0 }], [], 'chest')
    expect(targeted).toEqual([{ slug: 'chest', groupCode: 'chest', active: true }])
  })

  it('zone ciblée sans donnée : émise quand même (visible en accent sur le schéma)', () => {
    const entries = buildBodyPartData('back', groups, [], 'shoulder')
    expect(entries).toContainEqual({ slug: 'deltoids', groupCode: 'shoulder', active: true })
  })

  it('zone ciblée avec donnée : l’entrée est marquée active (l’intensité reste fournie)', () => {
    const entries = buildBodyPartData('front', groups, [], 'thigh')
    expect(entries).toEqual([
      { slug: 'quadriceps', groupCode: 'thigh', intensity: 5, active: true },
    ])
  })

  it('groupe inconnu ciblé : aucune entrée (mapping inexistant)', () => {
    expect(buildBodyPartData('front', groups, [], 'unknown_group')).toEqual(
      buildBodyPartData('front', groups, []),
    )
  })
})

describe('trendDirection', () => {
  const series = (values: number[]) => values.map((value) => ({ value }))

  it('hausse / baisse / stable', () => {
    expect(trendDirection(series([38, 41.5, 49]))).toBe('up')
    expect(trendDirection(series([49, 41.5, 38]))).toBe('down')
    expect(trendDirection(series([40, 42, 40]))).toBe('flat')
  })

  it('série trop courte ou sans base : null', () => {
    expect(trendDirection([])).toBeNull()
    expect(trendDirection(series([40]))).toBeNull()
    expect(trendDirection(series([0, 40]))).toBeNull()
  })
})
