/**
 * F14 — Tests des règles d'affichage centralisées de la comparaison.
 *
 * Contrat : la comparabilité, les caveats et l'état de calibration viennent du
 * backend ; `canShowDifference` est LA règle qui interdit tout écart chiffré
 * aux niveaux `different` / `unknown`. Les séances `artifact` sont exclues de
 * la courbe de progression (règle d'affichage, le backend marque seulement).
 */

import i18n from '@/i18n'
import { describe, expect, it } from 'vitest'

import type { components } from '@/api/schema'
import type { ComparabilityLevel } from '@/components/ComparabilityBadge'
import type { AnalyticsResult, SessionAnalytics } from '@/features/analytics/types'

import { comparabilityFixture, progressFixture } from './fixtures'
import {
  canShowDifference,
  caveatItems,
  DEFAULT_BALANCE_FILTERS,
  DEFAULT_PROGRESS_FILTERS,
  PROGRESS_LEVELS,
  progressChartPoints,
  sideBySideRows,
  toBalanceQuery,
  toComparabilityView,
  toProgressPointView,
  toProgressQuery,
} from './mapping'

type Comparability = components['schemas']['Comparability']

/** Traduction réelle (fr forcée par `src/test/reset-language.ts`) : mêmes libellés que l'app. */
const t = i18n.t.bind(i18n)

describe('toComparabilityView — affinement de la réponse backend', () => {
  it.each(PROGRESS_LEVELS.map((level) => level))('niveau %s lu tel quel du backend', (level) => {
    const view = toComparabilityView(comparabilityFixture(level))
    expect(view.level).toBe(level)
    expect(view.reasons.length).toBeGreaterThan(0)
    expect(typeof view.deviceModelMatch).toBe('boolean')
  })

  it('niveau hors contrat → unknown (jamais recalculé, jamais planté)', () => {
    const raw: Comparability = {
      ...comparabilityFixture('identical'),
      setup_comparison: { level: 'mystery', reasons: [] },
    }
    expect(toComparabilityView(raw).level).toBe('unknown')
  })

  it('setup_comparison absent → unknown, caveats conservés', () => {
    const raw = comparabilityFixture('identical')
    // Le schéma généré type `setup_comparison` comme dictionnaire non nul ; on
    // simule un payload hors contrat (null) pour couvrir la lecture défensive.
    const view = toComparabilityView({
      ...raw,
      setup_comparison: null as unknown as Comparability['setup_comparison'],
    })
    expect(view.level).toBe('unknown')
    expect(view.caveats).toEqual(raw.caveats)
  })

  it('compte les calibrations applicables par séance', () => {
    expect(toComparabilityView(comparabilityFixture('equivalent')).calibrationCountA).toBe(0)
    const calibrated = toComparabilityView(comparabilityFixture('equivalent', { calibrated: true }))
    expect(calibrated.calibrationCountA).toBe(2)
    expect(calibrated.calibrationCountB).toBe(2)
  })

  it('option `calibrated` retire les caveats no_applicable_calibration_*', () => {
    const plain = toComparabilityView(comparabilityFixture('identical'))
    expect(plain.caveats).toContain('no_applicable_calibration_a')
    const calibrated = toComparabilityView(comparabilityFixture('identical', { calibrated: true }))
    expect(calibrated.caveats).not.toContain('no_applicable_calibration_a')
    expect(calibrated.caveats).not.toContain('no_applicable_calibration_b')
  })
})

describe('canShowDifference — règle d’affichage centralisée (F14)', () => {
  it('écart chiffré autorisé pour identical / equivalent / approximate', () => {
    expect(canShowDifference('identical')).toBe(true)
    expect(canShowDifference('equivalent')).toBe(true)
    expect(canShowDifference('approximate')).toBe(true)
  })

  it('AUCUN écart chiffré pour different / unknown', () => {
    expect(canShowDifference('different')).toBe(false)
    expect(canShowDifference('unknown')).toBe(false)
  })
})

describe('caveatItems — localisation des codes stables', () => {
  it('code connu : libellé i18n spécifique (fr)', () => {
    expect(caveatItems(['setup_not_detailed'], t)).toEqual([
      'Placement non détaillé : positions et distances non déclarées.',
    ])
  })

  it('code inconnu : repli « unknown » avec le code en clair (jamais de silence)', () => {
    expect(caveatItems(['mystery_code'], t)).toEqual([
      'Réserve signalée par le serveur (mystery_code).',
    ])
  })

  it('liste vide → aucun item', () => {
    expect(caveatItems([], t)).toEqual([])
  })
})

describe('progressChartPoints — courbe de progression (règles F14)', () => {
  it('exclut les séances marquées artifact du backend', () => {
    const rows = progressChartPoints(progressFixture().points)
    // 6 points dans la fixture, dont 1 artefact → 5 lignes.
    expect(rows).toHaveLength(5)
    expect(rows.map((row) => row.date)).not.toContain('2026-11-10')
  })

  it('chaque ligne porte la valeur de SON niveau seulement (les séries ne se croisent pas)', () => {
    const rows = progressChartPoints(progressFixture().points)
    for (const row of rows) {
      const filled = PROGRESS_LEVELS.filter((level) => row[level] !== undefined)
      expect(filled).toEqual([row.point.level])
      expect(row[row.point.level]).toBe(row.point.value)
    }
  })

  it('niveau hors contrat → unknown (point conservé, jamais recalculé)', () => {
    const point = progressFixture().points[0]
    const view = toProgressPointView({
      ...point,
      comparability_level: 'weird' as ComparabilityLevel,
    })
    expect(view.level).toBe('unknown')
    // Niveau hors contrat : le schéma généré est une enum stricte, on force la
    // valeur pour vérifier que la courbe retombe sur `unknown` sans planter.
    const rows = progressChartPoints([
      { ...point, comparability_level: 'weird' as unknown as ComparabilityLevel },
    ])
    expect(rows[0]?.['unknown']).toBe(point.value)
  })

  it('conservé l’ordre chronologique et le contexte d’infobulle', () => {
    const rows = progressChartPoints(progressFixture().points)
    expect(rows.map((row) => row.date)).toEqual([
      '2026-09-01',
      '2026-09-15',
      '2026-09-29',
      '2026-10-13',
      '2026-10-27',
    ])
    const first = rows[0] as (typeof rows)[number]
    expect(first.point).toMatchObject({
      value: 520.4,
      level: 'identical',
      exerciseName: 'Cycling Endurance',
      setupDeclared: true,
      setupName: 'Placement démo',
      calibrationApplicable: false,
    })
  })
})

describe('filtres d’affichage → paramètres backend', () => {
  it('toProgressQuery : id d’affichage vers id backend partagé, bornes incluses', () => {
    expect(toProgressQuery(DEFAULT_PROGRESS_FILTERS)).toEqual({ metric: 'rms' })
    expect(
      toProgressQuery({
        metricId: 'mean_frequency',
        exerciseId: 'ex-1',
        from: '2026-09-01',
        to: '2026-10-31',
      }),
    ).toEqual({ metric: 'mean_freq', exercise: 'ex-1', from: '2026-09-01', to: '2026-10-31' })
  })

  it('toBalanceQuery : id d’affichage vers id backend partagé, groupe inclus', () => {
    expect(toBalanceQuery(DEFAULT_BALANCE_FILTERS)).toEqual({ metric: 'rms' })
    expect(
      toBalanceQuery({ metricId: 'peak', groupCode: 'thigh', from: null, to: '2026-11-30' }),
    ).toEqual({ metric: 'peak', group: 'thigh', to: '2026-11-30' })
  })
})

function windowResult(channelId: number, metric: string, value: number): AnalyticsResult {
  return { id: `res-${metric}-${channelId}`, channel_id: channelId, metric, scope: 'window', value }
}

function runWith(results: AnalyticsResult[]): SessionAnalytics {
  return {
    id: 'run-test',
    session_id: 'session-0001',
    algorithm_version: '09.1.0',
    created_at: '2026-11-20T08:45:00Z',
    results,
    caveats: [],
  }
}

describe('sideBySideRows — indicateurs côte à côte (moyennes de fenêtre du backend)', () => {
  it('union des canaux des deux runs, valeurs par séance (null quand absente)', () => {
    const runA = runWith([windowResult(1, 'rms', 400), windowResult(2, 'rms', 350)])
    const runB = runWith([windowResult(1, 'rms', 420), windowResult(3, 'rms', 300)])

    expect(sideBySideRows('rms', runA, runB)).toEqual([
      { channelId: 1, valueA: 400, valueB: 420 },
      { channelId: 2, valueA: 350, valueB: null },
      { channelId: 3, valueA: null, valueB: 300 },
    ])
  })

  it('un seul indicateur : les autres métriques du run sont ignorées', () => {
    const runA = runWith([windowResult(1, 'rms', 400), windowResult(1, 'peak', 900)])
    expect(sideBySideRows('rms', runA, undefined)).toEqual([
      { channelId: 1, valueA: 400, valueB: null },
    ])
  })

  it('runs absents → aucune ligne', () => {
    expect(sideBySideRows('rms', undefined, undefined)).toEqual([])
  })
})
