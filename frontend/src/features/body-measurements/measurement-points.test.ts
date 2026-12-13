/**
 * Tests de la table PURE de coordonnées (F24) : couverture du catalogue et
 * validité des positions (pourcentages dans le cadre, vue dos décalée),
 * symétrie gauche/droite des points bilatéraux, clés et id DOM.
 */

import { describe, expect, it } from 'vitest'

import {
  MEASUREMENT_POINTS,
  MEASUREMENT_VIEW_BOX,
  asSide,
  markerStyle,
  pointForCode,
  pointsForView,
  sidesForChoice,
  valueInputId,
  valueKey,
  type MeasurementSide,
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

/** Points bilatéraux (membres) du catalogue — le tronc est unique. */
const BILATERAL_CODES = ['biceps', 'forearm', 'thigh', 'wrist', 'calf'] as const

const SIDES: readonly MeasurementSide[] = ['left', 'right']
const GENDERS = ['male', 'female'] as const

describe('measurement-points (F24)', () => {
  it('couvre les 9 points du catalogue, sans code inconnu', () => {
    expect(MEASUREMENT_POINTS.map((point) => point.code).sort()).toEqual([...CATALOG_CODES].sort())
  })

  it('donne à chaque point des coordonnées valides pour les deux sexes ET côtés', () => {
    for (const point of MEASUREMENT_POINTS) {
      for (const gender of GENDERS) {
        for (const side of SIDES) {
          const coords = point[gender][side]
          expect(coords.x, `${point.code}/${gender}/${side}`).toBeGreaterThan(0)
          expect(coords.y, `${point.code}/${gender}/${side}`).toBeGreaterThan(0)
        }
      }
    }
  })

  it('tronc : coordonnées gauche = droite ; bilatéral : miroir gauche/droite', () => {
    for (const point of MEASUREMENT_POINTS) {
      for (const gender of GENDERS) {
        const { left, right } = point[gender]
        if (BILATERAL_CODES.includes(point.code as (typeof BILATERAL_CODES)[number])) {
          // Miroir : les deux côtés sont symétriques et distincts.
          expect(left.x, `${point.code}/${gender}`).not.toBe(right.x)
          expect(left.y, `${point.code}/${gender}`).toBe(right.y)
        } else {
          // Tronc : sur la ligne médiane, les deux côtés sont identiques.
          expect(left).toEqual(right)
        }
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
      for (const gender of GENDERS) {
        for (const side of SIDES) {
          expect(point[gender][side].x, `${point.code}/${gender}/${side}`).toBeGreaterThanOrEqual(
            back.x,
          )
          expect(point[gender][side].x, `${point.code}/${gender}/${side}`).toBeLessThanOrEqual(
            back.x + back.width,
          )
        }
      }
    }
  })

  it('calcule des positions en pourcentage dans le cadre (0–100)', () => {
    for (const code of CATALOG_CODES) {
      for (const gender of GENDERS) {
        for (const side of [...SIDES, ''] as const) {
          const style = markerStyle(code, gender, side)
          expect(style, `${code}/${gender}/${side}`).not.toBeNull()
          const left = Number.parseFloat(style?.left ?? '')
          const top = Number.parseFloat(style?.top ?? '')
          expect(left, `${code}/${gender}/${side} left`).toBeGreaterThanOrEqual(0)
          expect(left, `${code}/${gender}/${side} left`).toBeLessThanOrEqual(100)
          expect(top, `${code}/${gender}/${side} top`).toBeGreaterThanOrEqual(0)
          expect(top, `${code}/${gender}/${side} top`).toBeLessThanOrEqual(100)
        }
      }
    }
  })

  it('côté vide : tronc = position unique, bilatéral = retombe sur le DROIT', () => {
    for (const code of CATALOG_CODES) {
      for (const gender of GENDERS) {
        const withoutSide = markerStyle(code, gender, '')
        const right = markerStyle(code, gender, 'right')
        expect(withoutSide, `${code}/${gender}`).toEqual(right)
      }
    }
  })

  it('retourne null pour un code hors catalogue', () => {
    expect(pointForCode('unknown')).toBeUndefined()
    expect(markerStyle('unknown', 'male', 'left')).toBeNull()
  })

  it('valueKey : code seul (tronc) ou code:côté (bilatéral)', () => {
    expect(valueKey('waist', '')).toBe('waist')
    expect(valueKey('biceps', 'left')).toBe('biceps:left')
    expect(valueKey('biceps', 'right')).toBe('biceps:right')
  })

  it('asSide : rétrécit le side brut de l’API (schéma : chaîne simple)', () => {
    expect(asSide('left')).toBe('left')
    expect(asSide('right')).toBe('right')
    expect(asSide('')).toBe('')
    expect(asSide(undefined)).toBe('')
    expect(asSide('upstream')).toBe('')
  })

  it('sidesForChoice : both → gauche puis droite (ordre canonique)', () => {
    expect(sidesForChoice('both')).toEqual(['left', 'right'])
    expect(sidesForChoice('left')).toEqual(['left'])
    expect(sidesForChoice('right')).toEqual(['right'])
  })

  it('valueInputId : id DOM unique par (point, côté)', () => {
    expect(valueInputId('waist', '')).toBe('measurement-value-waist')
    expect(valueInputId('biceps', 'left')).toBe('measurement-value-biceps-left')
    expect(valueInputId('biceps', 'right')).toBe('measurement-value-biceps-right')
  })
})
