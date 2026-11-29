import { http, HttpResponse } from 'msw'
import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { TEST_API_ORIGIN } from '@/test/api-origin'
import { renderWithProviders } from '@/test/render'
import { server } from '@/test/server'
import { useSessionStore, type SessionUser } from '@/features/authentication/sessionStore'

vi.stubEnv('VITE_API_BASE_URL', TEST_API_ORIGIN)

const { CoachDashboardPanel } = await import('./CoachDashboardPanel')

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

/** Profil coach d'un TIERS (scénario utilisateur cumulant sportif + coach). */
const OTHER_COACH_PROFILE = { id: 'f1111111-1111-4111-8111-f11111111111' }

/** Profil sportif du coach lui-même : exclu du tableau de bord. */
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

const TEAM = {
  id: '55555555-5555-4555-8555-555555555555',
  name: 'Club Démo',
  owner_id: USER.id,
  owner_email: USER.email,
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

interface SummaryOverrides {
  sessions?: Record<string, unknown>
  [key: string]: unknown
}

/** Synthèse mensuelle minimale (bloc `sessions` seul : c'est ce que lit le panneau). */
function summary(overrides: SummaryOverrides = {}) {
  return {
    athlete: { id: ATHLETE_A.id, sport: ATHLETE_A.sport },
    sessions: {
      count_7d: 1,
      count_30d: 4,
      count_90d: 10,
      total_duration_s: null,
      last_session: {
        id: 's0000000-0000-4000-8000-s00000000001',
        exercise: { id: 'e0000000-0000-4000-8000-e00000000001', name: 'Squat' },
        started_at: '2026-11-20T18:00:00Z',
        created_at: '2026-11-20T18:00:00Z',
      },
      attention_count: 2,
      completed_count: 4,
      attention: [],
      previous_7d_count: 0,
      previous_30d_count: 2,
      ...overrides.sessions,
    },
    daily_activity: { days: [] },
    trend: { period_days: 30, metric: 'rms', points: [], caveats: [], zone: null },
    muscles: { groups: [], muscles: [] },
    ...overrides,
  }
}

function paginated(results: object[]) {
  return { count: results.length, next: null, previous: null, results }
}

/** Invitations en attente, mutables pour le test d'acceptation. */
const pendingState = vi.hoisted(() => ({ grants: [] as Record<string, unknown>[] }))

function mockLists() {
  server.use(
    // Le filtre des partages directs attend d'abord le profil coach chargé.
    http.get(`${O}/api/v1/coaches/me/`, () => HttpResponse.json(COACH_PROFILE)),
    http.get(`${O}/api/v1/athletes/`, () =>
      HttpResponse.json(paginated([OWN, ATHLETE_A, ATHLETE_B])),
    ),
    http.get(`${O}/api/v1/access-grants/`, ({ request }) => {
      const url = new URL(request.url)
      if (url.searchParams.get('status') === 'pending') {
        return HttpResponse.json(paginated(pendingState.grants))
      }
      return HttpResponse.json(
        paginated([
          grant(),
          grant({
            id: 'grant-0002',
            athlete_id: ATHLETE_B.id,
            athlete_display_name: ATHLETE_B.display_name,
            grantee_type: 'team',
            grantee_coach_id: null,
            grantee_team_id: TEAM.id,
            scopes: ['sessions:read'],
            expires_at: '2026-12-31T00:00:00Z',
          }),
        ]),
      )
    }),
    http.get(`${O}/api/v1/teams/`, () => HttpResponse.json(paginated([TEAM]))),
    http.get(`${O}/api/v1/athletes/:id/summary/`, ({ params }) => {
      if (params.id === ATHLETE_B.id) {
        return HttpResponse.json(
          summary({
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
          }),
        )
      }
      return HttpResponse.json(summary())
    }),
  )
}

function renderPanel() {
  useSessionStore.setState({ accessToken: 'test-access-token', user: USER })
  return renderWithProviders([{ path: '/app/coach', element: <CoachDashboardPanel /> }], {
    initialEntries: ['/app/coach'],
  })
}

describe('Tableau de bord espace coach (F16)', () => {
  beforeEach(() => {
    pendingState.grants = []
  })

  it('liste les sportifs autorisés, groupés par type d’accès, sans le propre profil', async () => {
    mockLists()
    renderPanel()

    // Regroupement : partages directs + section équipe nommée.
    expect(await screen.findByText('Partages directs')).toBeTruthy()
    expect(screen.getByText('Équipe « Club Démo »')).toBeTruthy()
    // Le propre profil du coach est exclu.
    expect(screen.queryByText('Coach Démo')).toBeNull()

    // Lignes : nom, sport, séances 7/30/90, dernière séance + exercice.
    // Chaque texte apparaît deux fois (tableau desktop + cartes mobiles dans le DOM).
    expect(screen.getAllByText('Lucas Démo')).toHaveLength(2)
    expect(screen.getAllByText('Haltérophilie')).toHaveLength(2)
    expect(screen.getAllByText('1 / 4 / 10')).toHaveLength(2)
    expect(screen.getAllByText('Squat')).toHaveLength(2)
    expect(screen.getAllByText('Emma Sprint')).toHaveLength(2)
    expect(screen.getAllByText('0 / 2 / 5')).toHaveLength(2)
    expect(screen.getAllByText('Aucune séance')).toHaveLength(2)

    // Alertes : badge pour A, « Aucune » pour B.
    expect(screen.getAllByText('2 séance(s) à examiner')).toHaveLength(2)
    expect(screen.getAllByText('Aucune').length).toBeGreaterThanOrEqual(2)

    // Accès : scopes en langage clair + type de bénéficiaire + expiration.
    expect(screen.getAllByText('Lecture des séances d’entraînement')).toHaveLength(4)
    expect(screen.getAllByText('Lecture des résultats d’analyse')).toHaveLength(2)
    expect(screen.getAllByText('Partage direct · Sans expiration')).toHaveLength(2)
    expect(screen.getAllByText(/Équipe « Club Démo » · Expire le/)).toHaveLength(2)

    // Lien vers la fiche du sportif (une par version de rendu).
    const links = screen.getAllByRole('link', { name: 'Voir la fiche' })
    expect(links).toHaveLength(4)
    expect(links[0].getAttribute('href')).toContain('/app/coach/athletes/')
  })

  it('recherche côté client sur le nom du sportif', async () => {
    mockLists()
    renderPanel()
    const user = userEvent.setup()

    await screen.findAllByText('Lucas Démo')
    await user.type(screen.getByRole('textbox'), 'emma')

    await screen.findAllByText('Emma Sprint')
    expect(screen.queryAllByText('Lucas Démo')).toHaveLength(0)
  })

  it('accepte une invitation en attente : POST puis la liste se met à jour', async () => {
    pendingState.grants = [
      grant({
        id: 'grant-pending',
        athlete_id: 'd0000000-0000-4000-8000-d00000000001',
        athlete_display_name: 'Marc En Attente',
        status: 'pending',
        scopes: ['sessions:read'],
      }),
    ]
    let acceptCalls = 0
    mockLists()
    server.use(
      http.post(`${O}/api/v1/access-grants/:id/accept/`, () => {
        acceptCalls += 1
        pendingState.grants = []
        return HttpResponse.json({ id: 'grant-pending', status: 'active' })
      }),
    )
    renderPanel()
    const user = userEvent.setup()

    expect(await screen.findByText('Marc En Attente')).toBeTruthy()
    await user.click(screen.getByRole('button', { name: 'Accepter' }))

    await waitFor(() => expect(acceptCalls).toBe(1))
    // Invalidation : la liste des invitations est rechargée et vide.
    await screen.findAllByText('Lucas Démo')
    expect(screen.queryAllByText('Marc En Attente')).toHaveLength(0)
    expect(screen.queryByRole('button', { name: 'Accepter' })).toBeNull()
  })

  it('état vide quand aucun sportif n’a encore autorisé le coach', async () => {
    server.use(
      http.get(`${O}/api/v1/coaches/me/`, () => HttpResponse.json(COACH_PROFILE)),
      http.get(`${O}/api/v1/athletes/`, () => HttpResponse.json(paginated([OWN]))),
      http.get(`${O}/api/v1/access-grants/`, () => HttpResponse.json(paginated([]))),
      http.get(`${O}/api/v1/teams/`, () => HttpResponse.json(paginated([]))),
    )
    renderPanel()

    expect(await screen.findByText('Aucun sportif ne vous a encore autorisé')).toBeTruthy()
  })

  it('utilisateur cumulant sportif + coach : ses propres partages accordés ne comptent pas comme accès', async () => {
    // Le backend renvoie aussi les grants ACCORDÉS par l'utilisateur (en tant
    // que propriétaire de son profil sportif). Celui-ci est adressé à un autre
    // coach pour MON propre profil : il ne doit ni créer de ligne ni apparaître
    // comme un des mes accès.
    const activeGrants = [
      grant({
        id: 'grant-own-profile',
        athlete_id: OWN.id,
        athlete_display_name: OWN.display_name,
        granted_by_id: USER.id,
        grantee_coach_id: OTHER_COACH_PROFILE.id,
      }),
      grant(), // partage direct m'adressant (mon profil coach)
    ]
    server.use(
      http.get(`${O}/api/v1/coaches/me/`, () => HttpResponse.json(COACH_PROFILE)),
      http.get(`${O}/api/v1/athletes/`, () => HttpResponse.json(paginated([OWN, ATHLETE_A]))),
      // Le backend filtre par `status` : les invitations en attente sont vides ici.
      http.get(`${O}/api/v1/access-grants/`, ({ request }) => {
        const url = new URL(request.url)
        if (url.searchParams.get('status') === 'pending') return HttpResponse.json(paginated([]))
        return HttpResponse.json(paginated(activeGrants))
      }),
      http.get(`${O}/api/v1/teams/`, () => HttpResponse.json(paginated([]))),
      http.get(`${O}/api/v1/athletes/:id/summary/`, () => HttpResponse.json(summary())),
    )
    renderPanel()

    expect(await screen.findAllByText('Lucas Démo')).toBeTruthy()
    // Mon propre profil reste exclu, même si un partage le concerne.
    expect(screen.queryByText('Coach Démo')).toBeNull()
    // L'accès de Lucas vient du partage direct m'adressant : aucune fuite du
    // grant accordé à l'autre coach (un seul « Partage direct » par rendu).
    expect(screen.getAllByText('Partage direct · Sans expiration')).toHaveLength(2)
  })
})
