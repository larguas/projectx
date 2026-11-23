import type { components } from '@/api/schema'

/**
 * Fixtures des endpoints feature 12 (backend) — inspirées des payloads réels
 * de la pile de dev. // MOCK(backend-12) : à retirer si le contrat change ;
 * listées dans docs/MOCKS.md.
 */

type Insight = components['schemas']['Insight']
type SessionInsights = components['schemas']['SessionInsights']
type AssistantStatus = components['schemas']['AssistantStatus']
type AssistantQueryResponse = components['schemas']['AssistantQueryResponse']

export const MOCK_SESSION_ID = 'd79d9adb-359c-4679-8a7e-1cb0178916b9'
export const MOCK_RUN_ID = 'a8f181f0-0000-4000-8000-000000000000'

// --- Insights par type (formes réelles, cf. backend/docs/12-ai-engine.md) --------

/** `muscle` : top 3 canaux par RMS moyen ; un canal sans muscle déclaré. */
export function muscleInsight(overrides: Partial<Insight> = {}): Insight {
  return {
    type: 'muscle',
    sufficiency: 'sufficient',
    caveats: ['no_applicable_calibration'],
    data: {
      channels: [
        {
          channel_id: 1,
          muscle_code: 'biceps_brachii',
          side: 'left',
          mean_rms: 42.7,
          share_pct: 38.2,
        },
        {
          channel_id: 2,
          muscle_code: 'deltoid_anterior',
          side: 'right',
          mean_rms: 31.5,
          share_pct: 28.1,
        },
        { channel_id: 3, muscle_code: null, side: null, mean_rms: 19.4, share_pct: 23.7 },
      ],
    },
    ...overrides,
  }
}

/** `movement` : répétitions + normes IMU ; toutes `null` si insuffisant. */
export function movementInsight(overrides: Partial<Insight> = {}): Insight {
  return {
    type: 'movement',
    sufficiency: 'sufficient',
    caveats: [],
    data: {
      repetition_count: 24,
      angular_speed_mean: 3.42,
      accel_norm_mean: 1.87,
      duration_s: 42.5,
    },
    ...overrides,
  }
}

/** `fatigue` : dérive de fréquence médiane (indicateur indirect). */
export function fatigueInsight(overrides: Partial<Insight> = {}): Insight {
  return {
    type: 'fatigue',
    sufficiency: 'sufficient',
    caveats: [],
    data: { drift_pct: -0.4, direction: 'stable', windows_used: 483 },
    ...overrides,
  }
}

/** `balance` : paires G/D du placement déclaré ; `comparable` piloté par le backend. */
export function balanceInsight(overrides: Partial<Insight> = {}): Insight {
  return {
    type: 'balance',
    sufficiency: 'sufficient',
    caveats: [],
    data: {
      comparable: true,
      pairs: [
        { muscle_code: 'biceps_brachii', left: 41.2, right: 39.8, diff_pct: 3.2 },
        { muscle_code: 'deltoid_anterior', left: 30.1, right: 33.6, diff_pct: 10.4 },
      ],
    },
    ...overrides,
  }
}

/** `progress` : comparabilité vs séance analysée précédente (raisons en texte libre). */
export function progressInsight(overrides: Partial<Insight> = {}): Insight {
  return {
    type: 'progress',
    sufficiency: 'sufficient',
    caveats: [],
    data: {
      previous_session_id: '0f5b2c1e-3467-4abc-9def-1234567890ab',
      level: 'identical',
      reasons: ['Même setup (même version).'],
    },
    ...overrides,
  }
}

/** Insight insuffisant : valeurs `null`, message explicite côté frontend. */
export function insufficientInsight(type: Insight['type']): Insight {
  switch (type) {
    case 'muscle':
      return muscleInsight({
        sufficiency: 'insufficient',
        caveats: ['insufficient_windows'],
        data: { channels: [] },
      })
    case 'movement':
      return movementInsight({
        sufficiency: 'insufficient',
        caveats: ['insufficient_windows'],
        data: {
          repetition_count: null,
          angular_speed_mean: null,
          accel_norm_mean: null,
          duration_s: null,
        },
      })
    case 'fatigue':
      return fatigueInsight({
        sufficiency: 'insufficient',
        caveats: ['insufficient_windows'],
        data: { drift_pct: null, direction: null, windows_used: null },
      })
    case 'balance':
      return balanceInsight({
        sufficiency: 'insufficient',
        caveats: ['one_side_only'],
        data: { comparable: false, pairs: [] },
      })
    default:
      return progressInsight({
        sufficiency: 'insufficient',
        caveats: ['no_previous_session'],
        data: { previous_session_id: null, level: null, reasons: [] },
      })
  }
}

/** Réponse `GET /sessions/{id}/insights/` : 5 insights dans l'ordre du contrat. */
export function sessionInsightsFixture(overrides: Partial<SessionInsights> = {}): SessionInsights {
  return {
    run_id: MOCK_RUN_ID,
    algorithm_version: '1.0.0',
    insights: [
      muscleInsight(),
      movementInsight(),
      fatigueInsight(),
      balanceInsight(),
      progressInsight(),
    ],
    ...overrides,
  }
}

// --- Assistant ------------------------------------------------------------------

/** `GET /assistant/` : statut + questions suggérées (ids stables). */
export function assistantStatusFixture(overrides: Partial<AssistantStatus> = {}): AssistantStatus {
  return {
    enabled: true,
    suggested_questions: [
      'muscle_load',
      'activity_evolution',
      'fatigue_trend',
      'left_right_balance',
    ],
    ...overrides,
  }
}

/** Réponse 200 de `POST /assistant/query/` (formes par intention). */
export function assistantAnswerFixture(
  overrides: Partial<AssistantQueryResponse> = {},
): AssistantQueryResponse {
  return {
    intent: 'muscle_load',
    refusal: null,
    answer: {
      channels: [
        {
          channel_id: 1,
          muscle_code: 'biceps_brachii',
          side: 'left',
          mean_rms: 42.7,
          share_pct: 38.2,
        },
        {
          channel_id: 2,
          muscle_code: 'deltoid_anterior',
          side: 'right',
          mean_rms: 31.5,
          share_pct: 28.1,
        },
      ],
    },
    caveats: ['no_applicable_calibration'],
    sources: ['session', 'insights'],
    ...overrides,
  }
}

/** Refus médical : `answer` null, code stable `medical`. */
export function medicalRefusalFixture(): AssistantQueryResponse {
  return {
    intent: 'general',
    refusal: { code: 'medical' },
    answer: null,
    caveats: [],
    sources: [],
  }
}

/** Hors périmètre : `answer` null, intention `unsupported`. */
export function unsupportedFixture(): AssistantQueryResponse {
  return {
    intent: 'unsupported',
    refusal: null,
    answer: null,
    caveats: [],
    sources: [],
  }
}

/** `activity_evolution` en contexte période (défaut backend : 30 jours). */
export function activityEvolutionFixture(): AssistantQueryResponse {
  return {
    intent: 'activity_evolution',
    refusal: null,
    answer: {
      metric: 'rms',
      points_count: 12,
      first_value: 38.4,
      last_value: 44.9,
      delta_pct: 16.9,
    },
    caveats: ['artifact_sessions_present'],
    sources: ['progress'],
  }
}

/** `left_right_balance` en contexte période : payload `AthleteBalance` complet. */
export function balancePeriodFixture(): AssistantQueryResponse {
  return {
    intent: 'left_right_balance',
    refusal: null,
    answer: {
      metric: 'rms',
      group: null,
      period: { start: '2026-10-24', end: '2026-11-23' },
      session_count: 8,
      muscles: [
        {
          code: 'biceps_brachii',
          name: 'Biceps brachial',
          group_code: 'upper_arm',
          group_name: 'Bras',
          value: 40.5,
          sides: { left: 41.2, right: 39.8 },
          asymmetry_pct: 3.2,
          session_count: 6,
        },
      ],
      conditions: {
        setup_declared: true,
        setup_detailed: true,
        mvc_calibration_applicable: false,
        sides_covered: { left: true, right: true },
      },
      comparable: true,
      caveats: ['no_applicable_calibration'],
    },
    caveats: [],
    sources: ['balance'],
  }
}

// --- Dépendances auxiliaires (catalogue muscles, sportifs autorisés) -------------

const UPPER_ARM_GROUP: components['schemas']['MuscleGroup'] = {
  id: 'mg-1',
  code: 'upper_arm',
  name: 'Bras',
  body_region: 'upper_limb',
}

export const MOCK_MUSCLES: components['schemas']['Muscle'][] = [
  {
    id: 'mus-1',
    code: 'biceps_brachii',
    name: 'Biceps brachial',
    latin_name: 'M. biceps brachii',
    muscle_group: UPPER_ARM_GROUP,
    region: 'face antérieure',
    side_relevant: true,
  },
  {
    id: 'mus-2',
    code: 'deltoid_anterior',
    name: 'Deltoïde antérieur',
    latin_name: 'M. deltoideus (pars clavicularis)',
    muscle_group: UPPER_ARM_GROUP,
    region: 'épaule',
    side_relevant: true,
  },
]
