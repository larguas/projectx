import { http, HttpResponse } from 'msw'
import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { TEST_API_ORIGIN } from '@/test/api-origin'
import { renderWithProviders } from '@/test/render'
import { server } from '@/test/server'
import { useSessionStore, type SessionUser } from '@/features/authentication/sessionStore'

vi.stubEnv('VITE_API_BASE_URL', TEST_API_ORIGIN)

const { CoachComparisonPanel } = await import('./CoachComparisonPanel')

const O = TEST_API_ORIGIN

/** Compte coach connecté (l'espace coach suit les AUTRES utilisateurs). */
const USER: SessionUser = {
  id: '44444444-4444-4444-8444-444444444444',
  email: 'coach@demo.local',
  first_name: 'Coach',
  last_name: 'Démo',
  is_active: true,
  date_joined: '2026-11-01T00:00:00Z',
  email_verified_at: '2026-11-01T00:00:00Z',
  photo: null,
  locale: 'fr',
  timezone: 'Europe/Paris',
}

/**
 * Profil coach du compte connecté : `grantee_coach_id` des partages directs
 * référence ce PROFIL (pas l'id utilisateur), comme côté backend.
 */
const COACH_PROFILE = { id: 'f0000000-0000-4000-8000-f00000000001' }

/** Profil sportif du coach lui-même : exclu de la comparaison. */
const OWN = {
  id: 'c0000000-0000-4000-8000-c00000000001',
  email: 'coach@demo.local',
  display_name: 'Coach Démo',
  date_of_birth: '1985-01-01',
  sex: 'male',
  height_cm: 178,
  weight_kg: 76,
  dominant_side: 'right',
  sport: 'Rugby',
  notes: null,
  created_at: '2026-01-01T00:00:00Z',
  updated_at: '2026-01-01T00:00:00Z',
}

const ATHLETE_A = {
  id: 'a0000000-0000-4000-8000-a00000000001',
  email: null,
  display_name: 'Lucas Démo',
  date_of_birth: '1992-03-01',
  sex: 'male',
  height_cm: 185,
  weight_kg: 88,
  dominant_side: 'right',
  sport: 'Haltérophilie',
  notes: null,
  created_at: '2026-01-01T00:00:00Z',
  updated_at: '2026-01-01T00:00:00Z',
}

const ATHLETE_B = {
  id: 'b0000000-0000-4000-8000-b00000000001',
  email: null,
  display_name: 'Emma Sprint',
  date_of_birth: '1995-07-01',
  sex: 'female',
  height_cm: 168,
  weight_kg: 62,
  dominant_side: 'left',
  sport: 'Athlétisme',
  notes: null,
  created_at: '2026-01-01T00:00:00Z',
  updated_at: '2026-01-01T00:00:00Z',
}

function grant(overrides: Record<string, unknown> = {}) {
  return {
    id: 'grant-0001',
    athlete_id: ATHLETE_A.id,
    athlete_display_name: ATHLETE_A.display_name,
    granted_by_id: USER.id,
    grantee_type: 'coach',
    grantee_coach_id: COACH_PROFILE.id,
    grantee_team_id: null,
    scopes: ['sessions:read', 'analytics:read'],
    status: 'active',
    granted_at: '2026-11-01T00:00:00Z',
    revoked_at: null,
    expires_at: null,
    created_at: '2026-11-01T00:00:00Z',
    ...overrides,
  }
}

/** Progression minimale (feature 12) : un point par séance analysée. */
function progress(overrides: Record<string, unknown> = {}) {
  return {
    metric: 'rms',
    exercise: null,
    period: { start: null, end: null },
    baseline: { session_id: 's0000000-0000-4000-8000-s00000000001', date: '2026-10-05' },
    points: [
      {
        session_id: 's0000000-0000-4000-8000-s00000000001',
        date: '2026-10-05',
        value: 38.2,
        exercise_name: 'Squat',
        setup_declared: true,
        setup_name: 'Placement démo',
        setup_version: 1,
        calibration_applicable: true,
        comparability_level: 'identical',
        artifact: false,
      },
      {
        session_id: 's0000000-0000-4000-8000-s00000000002',
        date: '2026-11-20',
        value: 42.5,
        exercise_name: 'Squat',
        setup_declared: true,
        setup_name: 'Placement démo',
        setup_version: 1,
        calibration_applicable: true,
        comparability_level: 'identical',
        artifact: false,
      },
    ],
    caveats: [],
    ...overrides,
  }
}

/** Équilibre G/D minimal (feature 12) : conditions + caveats stables. */
function balance(overrides: Record<string, unknown> = {}) {
  return {
    metric: 'rms',
    group: null,
    period: { start: '2026-10-25', end: '2026-11-24' },
    session_count: 3,
    muscles: [],
    conditions: {
      setup_declared: true,
      setup_detailed: true,
      mvc_calibration_applicable: true,
      sides_covered: { left: true, right: true },
    },
    comparable: true,
    caveats: [],
    ...overrides,
  }
}

function paginated(results: object[]) {
  return { count: results.length, next: null, previous: null, results }
}

/**
 * Liste des sportifs + progressions/équilibres. `progressOverride` remplace la
 * progression d'un sportif (ex. erreur 500) pour tester l'isolation des pannes.
 */
function mockData(progressOverride?: { athleteId: string; response: () => Response }) {
  server.use(
    // Le filtre des partages directs attend d'abord le profil coach chargé.
    http.get(`${O}/api/v1/coaches/me/`, () => HttpResponse.json(COACH_PROFILE)),
    http.get(`${O}/api/v1/athletes/`, () =>
      HttpResponse.json(paginated([OWN, ATHLETE_A, ATHLETE_B])),
    ),
    http.get(`${O}/api/v1/access-grants/`, () =>
      HttpResponse.json(
        paginated([
          grant(),
          grant({
            id: 'grant-0002',
            athlete_id: ATHLETE_B.id,
            athlete_display_name: ATHLETE_B.display_name,
          }),
        ]),
      ),
    ),
    http.get(`${O}/api/v1/athletes/:id/progress/`, ({ params }) => {
      if (params.id === ATHLETE_A.id) {
        return HttpResponse.json(progress())
      }
      if (params.id === ATHLETE_B.id) {
        if (progressOverride?.athleteId === ATHLETE_B.id) return progressOverride.response()
        return HttpResponse.json(
          progress({
            baseline: null,
            points: [
              {
                session_id: 's0000000-0000-4000-8000-s00000000010',
                date: '2026-11-18',
                value: 31.7,
                exercise_name: 'Cycling Sprint',
                setup_declared: true,
                setup_name: 'Placement démo 2',
                setup_version: 1,
                calibration_applicable: false,
                comparability_level: 'different',
                artifact: false,
              },
            ],
          }),
        )
      }
      return HttpResponse.json(
        { error: { code: 'not_found', message: 'Not found.' } },
        { status: 404 },
      )
    }),
    // Synthèse mensuelle : `useCoachAthletes` la charge pour chaque sportif,
    // même si le panneau de comparaison ne l'affiche pas.
    http.get(`${O}/api/v1/athletes/:id/summary/`, () =>
      HttpResponse.json({
        athlete: { id: 'a0000000-0000-4000-8000-a00000000001', sport: 'Haltérophilie' },
        sessions: {
          count_7d: 0,
          count_30d: 2,
          count_90d: 5,
          total_duration_s: null,
          last_session: null,
          attention_count: 0,
          completed_count: 2,
          attention: [],
          previous_7d_count: 0,
          previous_30d_count: 1,
        },
        daily_activity: { days: [] },
        trend: { period_days: 30, metric: 'rms', points: [], caveats: [], zone: null },
        muscles: { groups: [], muscles: [] },
      }),
    ),
    http.get(`${O}/api/v1/athletes/:id/balance/`, ({ params }) => {
      if (params.id === ATHLETE_A.id) {
        return HttpResponse.json(balance())
      }
      // B : pas de calibration MVC → non comparable + réserve stable.
      return HttpResponse.json(
        balance({
          session_count: 2,
          conditions: {
            setup_declared: true,
            setup_detailed: false,
            mvc_calibration_applicable: false,
            sides_covered: { left: true, right: true },
          },
          comparable: false,
          caveats: ['setup_not_detailed', 'no_mvc_calibration'],
        }),
      )
    }),
  )
}

function renderPanel() {
  useSessionStore.setState({ accessToken: 'test-access-token', user: USER })
  return renderWithProviders([{ path: '/app/coach/compare', element: <CoachComparisonPanel /> }], {
    initialEntries: ['/app/coach/compare'],
  })
}

describe('Comparaison de sportifs (F16)', () => {
  beforeEach(() => {
    useSessionStore.setState({ user: USER })
  })

  it('présente chaque sportif dans sa propre série, avec ses réserves et sans classement', async () => {
    mockData()
    renderPanel()

    // Les deux sportifs sont présélectionnés ; le propre profil est absent.
    expect(await screen.findAllByText('Lucas Démo')).toBeTruthy()
    expect(screen.getAllByText('Emma Sprint').length).toBeGreaterThan(0)
    expect(screen.queryByText('Coach Démo')).toBeNull()

    // Progression : dernière valeur, référence et nombre de séances analysées.
    expect(screen.getAllByText('Dernière valeur :')).toHaveLength(2)
    expect(screen.getByText('42,5 µV')).toBeTruthy()
    expect(screen.getByText(/Référence :/)).toBeTruthy()
    expect(screen.getAllByText('2 séance(s) analysée(s)')[0]).toBeTruthy()
    expect(screen.getByText('31,7 µV')).toBeTruthy()

    // Équilibre : mesurable pour A, non comparable pour B avec ses réserves.
    expect(screen.getByText('Équilibre mesurable')).toBeTruthy()
    expect(screen.getByText('Équilibre non comparable')).toBeTruthy()
    expect(
      screen.getByText('Aucune calibration MVC applicable couvrant les deux côtés sur la période.'),
    ).toBeTruthy()

    // Règle d'affichage : pas de classement entre sportifs.
    expect(screen.getByText('Pas de classement')).toBeTruthy()
  })

  it("l'erreur d'un sportif n'empêche pas l'affichage des autres", async () => {
    mockData({
      athleteId: ATHLETE_B.id,
      response: () =>
        HttpResponse.json({ error: { code: 'internal', message: 'Boom.' } }, { status: 500 }),
    })
    renderPanel()

    // A : sa progression s'affiche normalement.
    expect(await screen.findByText('42,5 µV')).toBeTruthy()
    // B : état d'erreur avec réessai ; aucune valeur de B n'est affichée.
    expect(screen.getByRole('button', { name: 'Réessayer' })).toBeTruthy()
    expect(screen.queryByText('31,7 µV')).toBeNull()
  })

  it('moins de deux sportifs sélectionnés : aucun indicateur affiché', async () => {
    mockData()
    renderPanel()
    const user = userEvent.setup()

    // Décocher un des deux sportifs présélectionnés.
    await screen.findAllByText('Lucas Démo')
    const checkboxes = screen.getAllByRole('checkbox')
    expect(checkboxes.length).toBe(2)
    await user.click(checkboxes[0])

    expect(
      await screen.findByText('Sélectionnez au moins deux sportifs pour comparer.'),
    ).toBeTruthy()
    // Les cartes de comparaison disparaissent (plus aucune dernière valeur).
    await waitFor(() => expect(screen.queryByText('Dernière valeur :')).toBeNull())
  })
})
