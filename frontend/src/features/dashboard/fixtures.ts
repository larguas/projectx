/**
 * F13 — Fixtures de test du tableau de bord.
 *
 * Modèles typés contre le schéma généré (`SessionList`, `AthleteProfile`) :
 * les endpoints sont déjà opérationnels, pas de marqueur `// MOCK(backend-NN)`.
 * Les réponses de run réutilisent `analytics/fixtures` (`succeededRunFixture`).
 * Les dates sont calculées relativement à « maintenant » pour que les fenêtres
 * glissantes (7/30/90 j) restent stables quel que soit le jour d'exécution.
 */

import type { components } from '@/api/schema'
import type { AthleteSummary } from '@/features/athletes/athleteApi'
import type { SessionListRow } from '@/features/sessions/sessionApi'

type Schemas = components['schemas']

/** Identifiants connus (stables, lisibles dans les logs de test). */
export const OWN_ATHLETE_ID = 'aaaaaaaa-1111-4111-8111-111111111101'
export const SHARED_ATHLETE_ID = 'bbbbbbbb-2222-4222-8222-222222222202'
export const SESSION_A_ID = 'cccccccc-3333-4333-8333-333333333301'
export const SESSION_B_ID = 'dddddddd-4444-4444-8444-444444444402'

/** Date ISO (date-time) à `days` jours avant « maintenant ». */
export function daysAgo(days: number): string {
  return new Date(Date.now() - days * 86_400_000).toISOString()
}

/** Date seule ('YYYY-MM-DD') à `days` jours avant « maintenant ». */
export function dateOnly(days: number): string {
  return daysAgo(days).slice(0, 10)
}

/** Les 14 dates UTC du bloc `daily_activity` (de l'ancienne à la récente). */
export function last14Dates(): string[] {
  return Array.from({ length: 14 }, (_, i) => dateOnly(13 - i))
}

/** Les 365 dates UTC du bloc `heatmap` (de l'ancienne à la récente). */
export function last365Dates(): string[] {
  return Array.from({ length: 365 }, (_, i) => dateOnly(364 - i))
}

/** Motif de 28 jours de la heatmap annuelle de démo (~2 séances/semaine, pics à 3). */
const HEATMAP_PATTERN = [
  1, 0, 0, 2, 1, 0, 0, 0, 1, 1, 0, 3, 0, 0, 1, 0, 2, 0, 0, 1, 0, 0, 2, 1, 0, 0, 1, 0,
] as const

/** Ligne de liste avec valeurs connues : terminée, exercice déclaré, 42 min. */
export function sessionRow(overrides: Partial<SessionListRow> = {}): SessionListRow {
  const startedAt = daysAgo(2)
  return {
    id: SESSION_A_ID,
    athlete: { id: OWN_ATHLETE_ID, sport: 'Rugby', display_name: null },
    session_type: 'training',
    setup: null,
    setup_declared: false,
    exercise: {
      id: 'f1234567-8abc-4def-8012-3456789abcdef0',
      name: 'Bench Press',
      movement_type: 'compound',
    },
    workout: null,
    status: 'completed',
    source: 'mobile',
    protocol_version: 1,
    started_at: startedAt,
    ended_at: new Date(Date.parse(startedAt) + 42 * 60_000).toISOString(),
    calibration_type: null,
    created_at: startedAt,
    warnings: [],
    notes: '',
    ...overrides,
  }
}

/**
 * Synthèse du tableau de bord (`GET /athletes/{id}/summary/`) : valeurs vides
 * par défaut (compte sans séance), à enrichir via `overrides`. Les nouveaux
 * blocs conservent leur forme backend réelle : 14 jours à zéro et agrégats
 * muscles vides.
 */
export function athleteSummary(overrides: Partial<AthleteSummary> = {}): AthleteSummary {
  return {
    athlete: { id: OWN_ATHLETE_ID, sport: 'Rugby', display_name: null },
    sessions: {
      count_7d: 0,
      count_30d: 0,
      count_90d: 0,
      total_duration_s: null,
      last_session: null,
      attention_count: 0,
      completed_count: 0,
      attention: [],
      previous_7d_count: 0,
      previous_30d_count: 0,
    },
    daily_activity: {
      days: last14Dates().map((date) => ({ date, session_count: 0, duration_s: 0 })),
    },
    heatmap: {
      days: last365Dates().map((date) => ({ date, session_count: 0, duration_s: 0 })),
    },
    trend: { period_days: 30, metric: 'rms', points: [], caveats: [], zone: null },
    muscles: { period_days: 30, metric: 'rms', groups: [], muscles: [], caveats: [] },
    ...overrides,
  }
}

/**
 * Synthèse riche et variée (démo cyclisme) : 14 séances sur 90 jours, activité
 * quotidienne sur les 14 derniers jours et bloc `muscles` à trois groupes
 * (`thigh` / `glutes` / `calf`, triés par value décroissant) — pour les tests
 * de page des nouvelles cartes. Les valeurs restent typées contre le schéma
 * régénéré ; `overrides` permet d'ajuster bloc par bloc.
 */
export function athleteSummaryWithMuscles(overrides: Partial<AthleteSummary> = {}): AthleteSummary {
  const base = athleteSummary()
  return {
    ...base,
    sessions: {
      ...base.sessions,
      count_7d: 5,
      previous_7d_count: 2,
      count_30d: 14,
      previous_30d_count: 6,
      count_90d: 14,
      total_duration_s: 14 * 55 * 60,
      last_session: sessionRow(),
      completed_count: 14,
    },
    daily_activity: {
      days: [1, 0, 2, 0, 1, 0, 0, 3, 1, 0, 2, 0, 1, 1].map((count, index) => ({
        date: last14Dates()[index],
        session_count: count,
        duration_s: count * 55 * 60,
      })),
    },
    // Grille annuelle vivante : motif de 28 jours répété (55 min par séance).
    heatmap: {
      days: last365Dates().map((date, index) => {
        const count = HEATMAP_PATTERN[index % HEATMAP_PATTERN.length] ?? 0
        return { date, session_count: count, duration_s: count * 55 * 60 }
      }),
    },
    trend: {
      period_days: 30,
      metric: 'rms',
      zone: null,
      points: [
        { session_id: SESSION_A_ID, date: daysAgo(26), value: 41 },
        { session_id: SESSION_B_ID, date: daysAgo(23), value: 44.5 },
        { session_id: SESSION_A_ID, date: daysAgo(19), value: 39 },
        { session_id: SESSION_B_ID, date: daysAgo(15), value: 47 },
        { session_id: SESSION_A_ID, date: daysAgo(11), value: 50.5 },
        { session_id: SESSION_B_ID, date: daysAgo(8), value: 46 },
        { session_id: SESSION_A_ID, date: daysAgo(4), value: 52 },
        { session_id: SESSION_B_ID, date: daysAgo(1), value: 49.5 },
      ],
      caveats: [],
    },
    muscles: {
      period_days: 30,
      metric: 'rms',
      groups: [
        {
          code: 'thigh',
          name: 'Cuisse',
          body_region: 'lower_limb',
          value: 46.8,
          session_count: 9,
          trend: [
            { session_id: SESSION_A_ID, date: daysAgo(28), value: 38 },
            { session_id: SESSION_B_ID, date: daysAgo(25), value: 41.5 },
            { session_id: SESSION_A_ID, date: daysAgo(21), value: 39 },
            { session_id: SESSION_B_ID, date: daysAgo(17), value: 45 },
            { session_id: SESSION_A_ID, date: daysAgo(13), value: 48.5 },
            { session_id: SESSION_B_ID, date: daysAgo(9), value: 44 },
            { session_id: SESSION_A_ID, date: daysAgo(6), value: 51 },
            { session_id: SESSION_B_ID, date: daysAgo(3), value: 53.5 },
            { session_id: SESSION_A_ID, date: daysAgo(1), value: 49 },
          ],
        },
        {
          code: 'glutes',
          name: 'Fessiers',
          body_region: 'trunk',
          value: 33.4,
          session_count: 7,
          trend: [
            { session_id: SESSION_A_ID, date: daysAgo(27), value: 29 },
            { session_id: SESSION_B_ID, date: daysAgo(22), value: 31.5 },
            { session_id: SESSION_A_ID, date: daysAgo(18), value: 30 },
            { session_id: SESSION_B_ID, date: daysAgo(14), value: 34 },
            { session_id: SESSION_A_ID, date: daysAgo(10), value: 35.5 },
            { session_id: SESSION_B_ID, date: daysAgo(5), value: 33 },
            { session_id: SESSION_A_ID, date: daysAgo(2), value: 36 },
          ],
        },
        {
          code: 'calf',
          name: 'Mollet',
          body_region: 'lower_limb',
          value: 21.9,
          session_count: 6,
          trend: [
            { session_id: SESSION_A_ID, date: daysAgo(26), value: 18 },
            { session_id: SESSION_B_ID, date: daysAgo(20), value: 20.5 },
            { session_id: SESSION_A_ID, date: daysAgo(16), value: 19 },
            { session_id: SESSION_B_ID, date: daysAgo(12), value: 23 },
            { session_id: SESSION_A_ID, date: daysAgo(7), value: 24.5 },
            { session_id: SESSION_B_ID, date: daysAgo(2), value: 22 },
          ],
        },
      ],
      muscles: [
        {
          code: 'vastus_lateralis',
          name: 'Vaste latéral',
          group_code: 'thigh',
          group_name: 'Cuisse',
          body_region: 'lower_limb',
          value: 47.1,
          sides: { left: 52.3, right: 41.8 },
          asymmetry_pct: 20.1,
        },
        {
          code: 'rectus_femoris',
          name: 'Rectus fémoral',
          group_code: 'thigh',
          group_name: 'Cuisse',
          body_region: 'lower_limb',
          value: 43.5,
          sides: { left: 44.1, right: 42.9 },
          asymmetry_pct: 2.7,
        },
        {
          code: 'gluteus_medius',
          name: 'Moyen fessier',
          group_code: 'glutes',
          group_name: 'Fessiers',
          body_region: 'trunk',
          value: 33.4,
          sides: { left: 35.6, right: 31.2 },
          asymmetry_pct: 12.4,
        },
        {
          code: 'gluteus_maximus',
          name: 'Grand fessier',
          group_code: 'glutes',
          group_name: 'Fessiers',
          body_region: 'trunk',
          value: 33.0,
          sides: { left: null, right: 33.0 },
          asymmetry_pct: null,
        },
        {
          code: 'gastrocnemius',
          name: 'Gastrocnémien',
          group_code: 'calf',
          group_name: 'Mollet',
          body_region: 'lower_limb',
          value: 21.9,
          sides: { left: 24.8, right: 19.1 },
          asymmetry_pct: 23.0,
        },
      ],
      // Même réserve que les données de démo (séances sans calibration).
      caveats: ['no_applicable_calibration'],
    },
    ...overrides,
  }
}

/** Profil sportif (propre = `email` renseigné ; partagé = `null`). */
export function athleteProfile(
  overrides: Partial<Schemas['AthleteProfile']> = {},
): Schemas['AthleteProfile'] {
  return {
    id: OWN_ATHLETE_ID,
    email: 'camille.dubois@example.com',
    display_name: 'Camille Dubois',
    date_of_birth: '1990-01-01',
    sex: 'female',
    height_cm: 172,
    weight_kg: 64,
    dominant_side: 'right',
    sport: 'Rugby',
    created_at: daysAgo(365),
    updated_at: daysAgo(365),
    photo: null,
    ...overrides,
  }
}

/** Enveloppe paginée générique (forme exacte du schéma généré). */
export function paginated<T>(results: readonly T[], extra: Record<string, unknown> = {}) {
  return { count: results.length, next: null, previous: null, results, ...extra }
}

/**
 * Progression pondérale (`GET /athletes/{id}/body-weight/progress/`) — carte
 * « Poids » du tableau de bord. Points chronologiques (du plus ancien au plus
 * récent), comme le backend.
 */
export function bodyWeightProgress(
  overrides: Partial<Schemas['BodyWeightProgress']> = {},
): Schemas['BodyWeightProgress'] {
  return {
    current_weight_kg: 72.5,
    target_weight_kg: 71,
    distance_to_goal_kg: 1.5,
    direction: 'lose',
    trend_kg_per_week: -0.2,
    trend_percent_per_week: -0.3,
    entry_count: 3,
    first_logged_on: dateOnly(18),
    last_logged_on: dateOnly(0),
    points: [
      { date: dateOnly(18), weight_kg: 73.1 },
      { date: dateOnly(9), weight_kg: 72.8 },
      { date: dateOnly(0), weight_kg: 72.5 },
    ],
    check_in: {
      due: true,
      next_due_on: dateOnly(-7),
      days_overdue: 0,
      interval_days: 7,
      reminders_enabled: true,
    },
    ...overrides,
  }
}
