/**
 * Tests de la table PURE de coordonnées (F24) : couverture du catalogue et
 * validité des positions (pourcentages dans le cadre, vue dos décalée).
 */

import { describe, expect, it } from 'vitest'

import {
  MEASUREMENT_POINTS,
  MEASUREMENT_VIEW_BOX,
  markerStyle,
  pointForCode,
  pointsForView,
} from './measurement-points'

/** Les 9 codes du catalogue backend (`apps/bodymeasurements/sites.py`). */
const CATALOG_CODES = [
  'neck',
  'chest',
  'waist',
  'biceps',
  'forearm',
  'thigh',
  'wrist',
  'hip',
  'calf',
] as const

describe('measurement-points (F24)', () => {
  it('couvre les 9 points du catalogue, sans code inconnu', () => {
    expect(MEASUREMENT_POINTS.map((point) => point.code).sort()).toEqual([...CATALOG_CODES].sort())
  })

  it('donne à chaque point des coordonnées valides pour les deux sexes', () => {
    for (const point of MEASUREMENT_POINTS) {
      for (const gender of ['male', 'female'] as const) {
        const coords = point[gender]
        expect(coords.x, `${point.code}/${gender}`).toBeGreaterThan(0)
        expect(coords.y, `${point.code}/${gender}`).toBeGreaterThan(0)
      }
    }
  })

  it('répartit les points face (7) / dos (2) comme le catalogue', () => {
    expect(pointsForView('front')).toHaveLength(7)
    expect(pointsForView('back')).toHaveLength(2)
    // Ordre du catalogue conservé (haut du corps vers le bas).
    expect(pointsForView('front').map((point) => point.code)).toEqual([
      'neck',
      'chest',
      'waist',
      'biceps',
      'forearm',
      'thigh',
      'wrist',
    ])
    expect(pointsForView('back').map((point) => point.code)).toEqual(['hip', 'calf'])
  })

  it('positionne les points du dos dans le cadre décalé (x ≥ 724)', () => {
    const back = MEASUREMENT_VIEW_BOX.back
    for (const point of pointsForView('back')) {
      for (const gender of ['male', 'female'] as const) {
        expect(point[gender].x).toBeGreaterThanOrEqual(back.x)
        expect(point[gender].x).toBeLessThanOrEqual(back.x + back.width)
      }
    }
  })

  it('calcule des positions en pourcentage dans le cadre (0–100)', () => {
    for (const code of CATALOG_CODES) {
      for (const gender of ['male', 'female'] as const) {
        const style = markerStyle(code, gender)
        expect(style, code).not.toBeNull()
        const left = Number.parseFloat(style?.left ?? '')
        const top = Number.parseFloat(style?.top ?? '')
        expect(left, `${code}/${gender} left`).toBeGreaterThanOrEqual(0)
        expect(left, `${code}/${gender} left`).toBeLessThanOrEqual(100)
        expect(top, `${code}/${gender} top`).toBeGreaterThanOrEqual(0)
        expect(top, `${code}/${gender} top`).toBeLessThanOrEqual(100)
      }
    }
  })

  it('retourne null pour un code hors catalogue', () => {
    expect(pointForCode('unknown')).toBeUndefined()
    expect(markerStyle('unknown', 'male')).toBeNull()
  })
})
