import type { components } from '@/api/schema'

type WorkoutSummary = components['schemas']['WorkoutSummary']
type SummarySegment = components['schemas']['SummarySegment']

/**
 * Fixtures « analyse du temps » — typées avec le schéma généré (jamais de
 * mock silencieux : ces données épousent le contrat `workout-summary` réel).
 */

/** Segment mesuré par défaut : série 1, chrono 75 s, repos à la cible. */
export function makeSegment(overrides: Partial<SummarySegment> = {}): SummarySegment {
  return {
    kind: 'set',
    number: 1,
    line_order: 1,
    work_seconds: 75,
    rest_taken_seconds: 90,
    rest_prescribed_seconds: 90,
    rest_gap_seconds: 0,
    rest_on_target: true,
    reps_actual: 12,
    reps_target: 10,
    seconds_actual: null,
    seconds_target: null,
    ...overrides,
  }
}

/** Récapitulatif complet : une ligne « Curl biceps » (2 séries) + 2 segments. */
export function makeTimeSummary(overrides: Partial<WorkoutSummary> = {}): WorkoutSummary {
  return {
    workout: { id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', name: 'Haut du corps' },
    rows: [
      {
        order: 1,
        exercise: {
          id: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
          name: 'Curl biceps',
          image_url: null,
          animation_url: null,
        },
        circuit: null,
        sets: [
          {
            set_number: 1,
            target: { reps: 10, seconds: null, weight: '60.00', rest_seconds: 90, reps_max: false },
            actual: { reps: 12, seconds: null, weight: '60.00' },
            compliance: { reps: 'above', seconds: null, weight: 'met', overall: 'met' },
            log_id: 'log-1',
          },
          {
            set_number: 2,
            target: { reps: 10, seconds: null, weight: '60.00', rest_seconds: 90, reps_max: false },
            actual: { reps: 8, seconds: null, weight: '60.00' },
            compliance: { reps: 'below', seconds: null, weight: 'met', overall: 'below' },
            log_id: 'log-2',
          },
        ],
      },
    ],
    extra_logs: [],
    segments: [
      makeSegment(),
      makeSegment({
        number: 2,
        work_seconds: 60,
        rest_taken_seconds: 60,
        rest_gap_seconds: -30,
        rest_on_target: false,
        reps_actual: 8,
      }),
    ],
    totals: {
      declared_sets: 2,
      logged_sets: 2,
      declared_reps: 20,
      actual_reps: 20,
      declared_seconds: 0,
      actual_seconds: 0,
      declared_volume_kg: '1200.00',
      actual_volume_kg: '1200.00',
      work_seconds_total: 135,
      rest_seconds_total: 150,
      work_rest_ratio: 0.9,
      rest_measured_segments: 2,
      rest_on_target_segments: 1,
    },
    ...overrides,
  }
}
