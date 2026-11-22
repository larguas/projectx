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

/** Ligne de liste avec valeurs connues : terminée, exercice déclaré, 42 min. */
export function sessionRow(overrides: Partial<SessionListRow> = {}): SessionListRow {
  const startedAt = daysAgo(2)
  return {
    id: SESSION_A_ID,
    athlete: { id: OWN_ATHLETE_ID, sport: 'Rugby' },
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
 * par défaut (compte sans séance), à enrichir via `overrides`.
 */
export function athleteSummary(overrides: Partial<AthleteSummary> = {}): AthleteSummary {
  return {
    athlete: { id: OWN_ATHLETE_ID, sport: 'Rugby' },
    sessions: {
      count_7d: 0,
      count_30d: 0,
      count_90d: 0,
      total_duration_s: null,
      last_session: null,
      attention_count: 0,
      completed_count: 0,
      attention: [],
    },
    trend: { period_days: 30, metric: 'rms', points: [], caveats: [] },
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
    ...overrides,
  }
}

/** Enveloppe paginée générique (forme exacte du schéma généré). */
export function paginated<T>(results: readonly T[], extra: Record<string, unknown> = {}) {
  return { count: results.length, next: null, previous: null, results, ...extra }
}
