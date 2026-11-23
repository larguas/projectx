/**
 * // MOCK(backend-09) — F14 : fixture de comparabilité pour les CINQ niveaux.
 * // MOCK(backend-12) — F14 : fixtures progression (niveaux mélangés + artefact)
 * et équilibre G/D (avec / sans conditions de mesure complètes).
 *
 * Les séances de démonstration ne couvrent que le niveau `identical` (même setup,
 * même appareil, aucune calibration) : ces fixtures, typées contre le schéma
 * généré, alimentent les tests MSW et les captures Playwright des autres niveaux.
 * Elles ne doivent JAMAIS être présentées comme des données réelles ; à retirer
 * dès que les données de démo couvrent l'ensemble des niveaux.
 */

import type { components } from '@/api/schema'
import type { ComparabilityLevel } from '@/components/ComparabilityBadge'

type Comparability = components['schemas']['Comparability']
type AthleteProgress = components['schemas']['AthleteProgress']
type AthleteBalance = components['schemas']['AthleteBalance']

/** Ids de séances fictifs (format UUID, lisibles dans les logs de test). */
export const FIXTURE_SESSION_A = 'f1400001-aaaa-4aaa-8aaa-aaaaaaaaaa01'
export const FIXTURE_SESSION_B = 'f1400002-bbbb-4bbb-8bbbb-bbbbbbbbbb02'

/** Raisons lues du backend (`compare_setups`) — un par niveau, texte final. */
const REASONS_BY_LEVEL: Record<ComparabilityLevel, string[]> = {
  identical: ['Même setup (même version).'],
  equivalent: [
    "Setups détaillés alignés : même correspondance muscle/côté, mêmes distances inter-électrodes, même modèle d'appareil.",
  ],
  approximate: ['Au moins un des setups est en mode simple : position et distances non déclarées.'],
  different: ['Correspondance muscle/côté différente : gastrocnemius (left).'],
  unknown: ['Un des deux setups est absent.'],
}

/** Caveats stables par niveau (codes du backend, réutilisables tels quels). */
const CAVEATS_BY_LEVEL: Record<ComparabilityLevel, string[]> = {
  identical: ['no_applicable_calibration_a', 'no_applicable_calibration_b'],
  equivalent: [],
  approximate: ['device_model_mismatch'],
  different: [],
  unknown: ['setup_not_declared_a'],
}

/** Une calibration MVC fictive (couvre les deux côtés, canal 1 et 2). */
const CALIBRATION_A = [
  { type: 'mvc', channel_id: 1, calibration_id: 'f1400003-cccc-4ccc-8ccc-cccccccccc03' },
  { type: 'mvc', channel_id: 2, calibration_id: 'f1400004-dddd-4ddd-8ddd-dddddddddd04' },
]

/**
 * // MOCK(backend-09) — Réponse de comparabilité pour un niveau donné.
 * `calibrated` : calibrations MVC applicables des deux côtés (retire les caveats
 * `no_applicable_calibration_*`).
 */
export function comparabilityFixture(
  level: ComparabilityLevel,
  options: { calibrated?: boolean } = {},
): Comparability {
  const calibrated = options.calibrated === true
  const caveats = CAVEATS_BY_LEVEL[level].filter((code) =>
    code.startsWith('no_applicable_calibration_') ? !calibrated : true,
  )
  return {
    sessions: { a: FIXTURE_SESSION_A, b: FIXTURE_SESSION_B },
    setup_comparison: { level, reasons: REASONS_BY_LEVEL[level] },
    calibrations: calibrated ? { a: CALIBRATION_A, b: CALIBRATION_A } : { a: [], b: [] },
    device_model_match: level !== 'approximate',
    caveats,
  }
}

/** Identifiants de points de progression fictifs (index local). */
function pointId(index: number): string {
  return `f14000${String(10 + index).padStart(2, '0')}-eeee-4eee-8eee-eeeeeeeeee0${index}`
}

/**
 * // MOCK(backend-12) — Progression avec niveaux MÉLANGÉS et une séance marquée
 * `artifact` (le backend marque, l'exclusion de la courbe est une règle
 * d'affichage frontend). Caveats : `mixed_comparability_levels` +
 * `artifact_sessions_present`.
 */
export function progressFixture(): AthleteProgress {
  const points = [
    { date: '2026-09-01', value: 520.4, level: 'identical' as const, artifact: false },
    { date: '2026-09-15', value: 545.1, level: 'equivalent' as const, artifact: false },
    { date: '2026-09-29', value: 538.7, level: 'approximate' as const, artifact: false },
    { date: '2026-10-13', value: 561.9, level: 'different' as const, artifact: false },
    { date: '2026-10-27', value: 549.3, level: 'unknown' as const, artifact: false },
    // Séance marquée artefact : exclue de la courbe par le frontend.
    { date: '2026-11-10', value: 780.2, level: 'identical' as const, artifact: true },
  ]
  return {
    metric: 'rms',
    exercise: null,
    period: { start: '2026-09-01', end: '2026-11-23' },
    baseline: { session_id: pointId(0), date: points[0].date },
    points: points.map((point, index) => ({
      session_id: pointId(index),
      date: point.date,
      value: point.value,
      exercise_name: index % 2 === 0 ? 'Cycling Endurance' : 'Hill Climb',
      setup_declared: point.level !== 'unknown',
      setup_name: point.level === 'unknown' ? null : 'Placement démo',
      setup_version: point.level === 'unknown' ? null : 1,
      calibration_applicable: false,
      comparability_level: point.level,
      artifact: point.artifact,
    })),
    caveats: ['mixed_comparability_levels', 'artifact_sessions_present'],
  }
}

/** Muscles d'équilibre fictifs (mêmes codes que le catalogue de démonstration). */
const BALANCE_MUSCLES = [
  {
    code: 'gluteus_maximus',
    name: 'Grand fessier',
    group_code: 'glutes',
    group_name: 'Fessiers',
    value: 533.1,
    sides: { left: 511.0, right: 555.2 },
    asymmetry_pct: 8.0,
  },
  {
    code: 'rectus_femoris',
    name: 'Rectus fémoral',
    group_code: 'thigh',
    group_name: 'Cuisse',
    value: 532.6,
    sides: { left: 511.2, right: 554.0 },
    asymmetry_pct: 7.7,
  },
]

/**
 * // MOCK(backend-12) — Équilibre G/D sur la période.
 * `comparable` : toutes les conditions de mesure sont réunies (placement détaillé
 * + calibration MVC applicable des deux côtés) → l'écart peut être présenté.
 * Sinon : réserves visibles, aucune conclusion (pas d'écart chiffré).
 */
export function balanceFixture(variant: 'comparable' | 'not-comparable'): AthleteBalance {
  const comparable = variant === 'comparable'
  return {
    metric: 'rms',
    group: null,
    period: { start: '2026-10-24', end: '2026-11-23' },
    session_count: 5,
    muscles: BALANCE_MUSCLES.map((muscle) => ({ ...muscle, session_count: 5 })),
    conditions: {
      setup_declared: true,
      setup_detailed: comparable,
      mvc_calibration_applicable: comparable,
      sides_covered: { left: true, right: true },
    },
    comparable,
    caveats: comparable ? [] : ['setup_not_detailed', 'no_mvc_calibration'],
  }
}
