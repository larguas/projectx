import { describe, expect, it } from 'vitest'

import type { PlanRow, PlanSet, WorkoutPlan } from '../sessionApi'
import {
  buildSteps,
  circuitRoundCount,
  currentRound,
  currentSet,
  focusStep,
  isRoundComplete,
  remainingSets,
  roundSegmentKey,
  roundSets,
  setSegmentKey,
  stepSets,
  stepState,
} from './steps'

type Row = PlanRow
type Set = PlanSet

const EX_A = 'ex-a-1111-4222-8333-444444444444'
const EX_B = 'ex-b-1111-4222-8333-444444444444'

function mkSet(n: number, overrides: Partial<Set> = {}): Set {
  return {
    set_number: n,
    target_reps: 10,
    target_seconds: null,
    target_weight: '60.00',
    rest_seconds: 90,
    target_reps_max: false,
    log: null,
    ...overrides,
  }
}

function mkRow(
  order: number,
  exerciseId: string,
  sets: Set[],
  circuit: Row['circuit'] = null,
): Row {
  return {
    order,
    exercise: { id: exerciseId, name: `Ex ${order}`, image_url: null, animation_url: null },
    target_sets: sets.length,
    circuit,
    sets,
  }
}

function mkPlan(rows: Row[]): WorkoutPlan {
  return { workout: { id: 'wk-1', name: 'Plan' }, rows }
}

const CIRCUIT = {
  token: 'tok-1',
  mode: 'circuit' as const,
  rounds: 3,
  gap: 0,
  rest: 120,
  every: null,
  count: null,
  cap: null,
}

describe('buildSteps', () => {
  it('une ligne hors circuit = une étape autonome (repos = dernière série)', () => {
    const steps = buildSteps(
      mkPlan([
        mkRow(1, EX_A, [mkSet(1), mkSet(2, { rest_seconds: 45 })]),
        mkRow(2, EX_B, [mkSet(1)]),
      ]),
    )
    expect(steps).toHaveLength(2)
    expect(steps[0].kind).toBe('exercise')
    expect(steps[0].key).toBe('row-1')
    expect(steps[0].totalSets).toBe(2)
    expect(steps[0].restSeconds).toBe(45)
    expect(steps[1].restSeconds).toBe(90)
  })

  it('regroupe les lignes d’un même circuit en une seule étape', () => {
    const steps = buildSteps(
      mkPlan([
        mkRow(1, EX_A, [mkSet(1)], CIRCUIT),
        mkRow(2, EX_B, [mkSet(1), mkSet(2)], CIRCUIT),
        mkRow(3, EX_A, [mkSet(1)], null),
      ]),
    )
    expect(steps).toHaveLength(2)
    const circuit = steps[0]
    expect(circuit.kind).toBe('circuit')
    expect(circuit.key).toBe('circuit-tok-1')
    expect(circuit.rows).toHaveLength(2)
    expect(circuit.totalSets).toBe(3)
    // Repos entre tours prescrit → il prime sur le repos des séries.
    expect(circuit.restSeconds).toBe(120)
    expect(steps[1].kind).toBe('exercise')
  })

  it('circuit sans repos entre tours → repli sur la dernière série', () => {
    const steps = buildSteps(
      mkPlan([
        mkRow(1, EX_A, [mkSet(1, { rest_seconds: 30 })], { ...CIRCUIT, rest: null }),
        mkRow(2, EX_B, [mkSet(1, { rest_seconds: 75 })], { ...CIRCUIT, rest: null }),
      ]),
    )
    expect(steps).toHaveLength(1)
    expect(steps[0].restSeconds).toBe(75)
  })

  it('compte les séries déjà journalisées', () => {
    const logged = mkSet(1, {
      log: {
        id: 'log-1',
        actual_reps: 10,
        actual_seconds: null,
        actual_weight: '60.00',
        notes: '',
        duration_seconds: null,
        rest_taken_seconds: null,
        logged_at: '2026-12-25T08:00:00Z',
      },
    })
    const steps = buildSteps(mkPlan([mkRow(1, EX_A, [logged, mkSet(2)])]))
    expect(steps[0].loggedSets).toBe(1)
    expect(steps[0].totalSets).toBe(2)
  })
})

describe('stepState / focusStep / stepSets', () => {
  const steps = buildSteps(mkPlan([mkRow(1, EX_A, [mkSet(1), mkSet(2)])]))

  it('todo par défaut, started après démarrage, done quand tout est journalisé', () => {
    expect(stepState(steps[0], new Set())).toBe('todo')
    expect(stepState(steps[0], new Set(['row-1']))).toBe('started')
    const done = buildSteps(
      mkPlan([
        mkRow(1, EX_A, [
          mkSet(1, {
            log: {
              id: 'l1',
              actual_reps: 1,
              actual_seconds: null,
              actual_weight: null,
              notes: '',
              duration_seconds: null,
              rest_taken_seconds: null,
              logged_at: '2026-12-25T08:00:00Z',
            },
          }),
          mkSet(2, {
            log: {
              id: 'l2',
              actual_reps: 1,
              actual_seconds: null,
              actual_weight: null,
              notes: '',
              duration_seconds: null,
              rest_taken_seconds: null,
              logged_at: '2026-12-25T08:00:00Z',
            },
          }),
        ]),
      ]),
    )
    // Tout journalisé → done même sans démarrage client explicite.
    expect(stepState(done[0], new Set())).toBe('done')
  })

  it('focusStep : première étape non terminée, null si tout est fait', () => {
    expect(focusStep(steps)?.key).toBe('row-1')
    const doneSteps = steps.map((step) => ({
      ...step,
      loggedSets: step.totalSets,
    }))
    expect(focusStep(doneSteps)).toBeNull()
  })

  it('stepSets aplatit les séries dans l’ordre du plan', () => {
    const flat = stepSets(steps[0])
    expect(flat.map((entry) => entry.set.set_number)).toEqual([1, 2])
    expect(flat.every((entry) => entry.row.order === 1)).toBe(true)
  })
})

describe('currentSet', () => {
  const log = {
    id: 'l1',
    actual_reps: 10,
    actual_seconds: null,
    actual_weight: '60.00',
    notes: '',
    duration_seconds: null,
    rest_taken_seconds: null,
    logged_at: '2026-12-25T08:00:00Z',
  }

  it('première série non journalisée, avec sa ligne et son index aplati', () => {
    const built = buildSteps(
      mkPlan([mkRow(1, EX_A, [mkSet(1, { log }), mkSet(2)]), mkRow(2, EX_B, [mkSet(1)])]),
    )
    const current = currentSet(built[0])
    expect(current?.row.order).toBe(1)
    expect(current?.set.set_number).toBe(2)
    expect(current?.flatIndex).toBe(1)
  })

  it('null quand toutes les séries sont journalisées', () => {
    const built = buildSteps(mkPlan([mkRow(1, EX_A, [mkSet(1, { log })])]))
    expect(currentSet(built[0])).toBeNull()
  })

  it('parcourt les lignes d’un circuit dans l’ordre du plan', () => {
    const built = buildSteps(
      mkPlan([mkRow(1, EX_A, [mkSet(1, { log })], CIRCUIT), mkRow(2, EX_B, [mkSet(1)], CIRCUIT)]),
    )
    const current = currentSet(built[0])
    expect(current?.row.order).toBe(2)
    expect(current?.flatIndex).toBe(1)
  })
})

describe('tours de circuit (validation tour par tour)', () => {
  const log = {
    id: 'l1',
    actual_reps: 10,
    actual_seconds: null,
    actual_weight: '60.00',
    notes: '',
    duration_seconds: null,
    rest_taken_seconds: null,
    logged_at: '2026-12-25T08:00:00Z',
  }

  /** Circuit de 3 tours × 2 stations : chaque ligne porte 3 séries (convention). */
  function mkCircuit(loggedRounds: number[]) {
    return buildSteps(
      mkPlan([
        mkRow(
          1,
          EX_A,
          [1, 2, 3].map((n) => mkSet(n, loggedRounds.includes(n) ? { log } : {})),
          CIRCUIT,
        ),
        mkRow(
          2,
          EX_B,
          [1, 2, 3].map((n) => mkSet(n, loggedRounds.includes(n) ? { log } : {})),
          CIRCUIT,
        ),
      ]),
    )[0]
  }

  it('circuitRoundCount : le max des séries d’une ligne circuit, 0 hors circuit', () => {
    expect(circuitRoundCount(mkCircuit([]))).toBe(3)
    // Ancien plan (1 série par ligne) → 1 tour : dégradation gracieuse.
    const legacy = buildSteps(
      mkPlan([mkRow(1, EX_A, [mkSet(1)], CIRCUIT), mkRow(2, EX_B, [mkSet(1)], CIRCUIT)]),
    )[0]
    expect(circuitRoundCount(legacy)).toBe(1)
    const isolated = buildSteps(mkPlan([mkRow(1, EX_A, [mkSet(1), mkSet(2)])]))[0]
    expect(circuitRoundCount(isolated)).toBe(0)
  })

  it('isRoundComplete : tous les sets du tour journalisés', () => {
    expect(isRoundComplete(mkCircuit([]), 1)).toBe(false)
    // Tour 1 entièrement journalisé (les deux stations).
    expect(isRoundComplete(mkCircuit([1]), 1)).toBe(true)
    // Tour 2 pas encore : incomplet.
    expect(isRoundComplete(mkCircuit([1]), 2)).toBe(false)
    // Tour au-delà des séries matérialisées → jamais complet.
    expect(isRoundComplete(mkCircuit([]), 9)).toBe(false)
  })

  it('isRoundComplete : un seul set manquant suffit à rendre le tour incomplet', () => {
    // Station 1 : tour 1 journalisé ; station 2 : pas encore.
    const step = buildSteps(
      mkPlan([
        mkRow(1, EX_A, [mkSet(1, { log }), mkSet(2)], CIRCUIT),
        mkRow(2, EX_B, [mkSet(1), mkSet(2)], CIRCUIT),
      ]),
    )[0]
    expect(isRoundComplete(step, 1)).toBe(false)
    expect(isRoundComplete(step, 2)).toBe(false)
  })

  it('currentRound : premier tour non entièrement journalisé, null quand tout est validé', () => {
    expect(currentRound(mkCircuit([]))).toBe(1)
    expect(currentRound(mkCircuit([1]))).toBe(2)
    expect(currentRound(mkCircuit([1, 2]))).toBe(3)
    expect(currentRound(mkCircuit([1, 2, 3]))).toBeNull()
  })

  it('roundSets : une série par station, dans l’ordre du plan', () => {
    const step = mkCircuit([])
    const flat = roundSets(step, 2)
    expect(flat.map((entry) => entry.row.order)).toEqual([1, 2])
    expect(flat.map((entry) => entry.set.set_number)).toEqual([2, 2])
    expect(roundSets(step, 9)).toEqual([])
  })

  it('remainingSets : séries non journalisées (lot de la fin anticipée), ordre du plan', () => {
    // Exercice isolé : série 1 validée → il reste la série 2.
    const isolated = buildSteps(
      mkPlan([mkRow(1, EX_A, [mkSet(1, { log }), mkSet(2), mkSet(3)])]),
    )[0]
    expect(remainingSets(isolated).map((entry) => entry.set.set_number)).toEqual([2, 3])
    // Circuit : tours 1-2 faits → il reste les tours 3, une entrée par station.
    const circuit = mkCircuit([1, 2])
    expect(remainingSets(circuit).map((entry) => [entry.row.order, entry.set.set_number])).toEqual([
      [1, 3],
      [2, 3],
    ])
    // Tout validé → lot vide.
    expect(remainingSets(mkCircuit([1, 2, 3]))).toEqual([])
  })

  it('clés de segments : uniques par série (exercice) et par tour (circuit)', () => {
    const isolated = buildSteps(mkPlan([mkRow(1, EX_A, [mkSet(1), mkSet(2)])]))[0]
    expect(setSegmentKey(isolated, 1, 1)).not.toBe(setSegmentKey(isolated, 1, 2))
    const circuit = mkCircuit([])
    expect(roundSegmentKey(circuit, 1)).not.toBe(roundSegmentKey(circuit, 2))
    // Une clé de segment ne collide jamais avec la clé de l'étape.
    expect(setSegmentKey(circuit, 1, 1)).not.toBe(circuit.key)
  })
})
