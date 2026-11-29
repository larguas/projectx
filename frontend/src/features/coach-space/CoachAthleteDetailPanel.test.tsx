import { http, HttpResponse } from 'msw'
import { screen } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { TEST_API_ORIGIN } from '@/test/api-origin'
import { renderWithProviders } from '@/test/render'
import { server } from '@/test/server'
import { useSessionStore, type SessionUser } from '@/features/authentication/sessionStore'

vi.stubEnv('VITE_API_BASE_URL', TEST_API_ORIGIN)

const { CoachAthleteDetailPanel } = await import('./CoachAthleteDetailPanel')

const O = TEST_API_ORIGIN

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

const ATHLETE = {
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

function grant(overrides: Record<string, unknown> = {}) {
  return {
    id: 'grant-0001',
    athlete_id: ATHLETE.id,
    athlete_display_name: ATHLETE.display_name,
    granted_by_id: USER.id,
    grantee_type: 'coach',
    grantee_coach_id: COACH_PROFILE.id,
    grantee_team_id: null,
    scopes: ['sessions:read', 'analytics:read', 'reports:read'],
    status: 'active',
    granted_at: '2026-11-01T00:00:00Z',
    revoked_at: null,
    expires_at: null,
    created_at: '2026-11-01T00:00:00Z',
    ...overrides,
  }
}

function paginated(results: object[]) {
  return { count: results.length, next: null, previous: null, results }
}

function renderPanel() {
  useSessionStore.setState({ accessToken: 'test-access-token', user: USER })
  return renderWithProviders(
    [{ path: '/app/coach/athletes/:athleteId', element: <CoachAthleteDetailPanel /> }],
    { initialEntries: [`/app/coach/athletes/${ATHLETE.id}`] },
  )
}

describe('Fiche sportif espace coach (F16)', () => {
  beforeEach(() => {
    useSessionStore.setState({ user: USER })
    // Le panneau lit les partages via `useCoachActiveGrants`, qui attend le profil.
    server.use(http.get(`${O}/api/v1/coaches/me/`, () => HttpResponse.json(COACH_PROFILE)))
  })

  it('affiche la bannière « autre utilisateur », le niveau d’accès et les raccourcis', async () => {
    server.use(
      http.get(`${O}/api/v1/athletes/${ATHLETE.id}/`, () => HttpResponse.json(ATHLETE)),
      http.get(`${O}/api/v1/access-grants/`, () => HttpResponse.json(paginated([grant()]))),
    )
    renderPanel()

    // Bannière : données d'un autre utilisateur + scopes du partage en clair.
    expect(await screen.findByText(/Vous consultez les données de Lucas Démo/)).toBeTruthy()
    expect(screen.getByText('Lecture des séances d’entraînement')).toBeTruthy()
    expect(screen.getByText('Lecture des résultats d’analyse')).toBeTruthy()

    // Tous les droits accordés : les quatre raccourcis sont des liens.
    const links = screen.getAllByRole('link')
    expect(links.map((link) => link.getAttribute('href'))).toEqual(
      expect.arrayContaining(['/app/sessions', '/app/comparisons?tab=progress']),
    )
    expect(screen.queryByText(/non accordé par ce partage/)).toBeNull()
  })

  it('grise les raccourcis dont le scope manque dans le partage', async () => {
    server.use(
      http.get(`${O}/api/v1/athletes/${ATHLETE.id}/`, () => HttpResponse.json(ATHLETE)),
      http.get(`${O}/api/v1/access-grants/`, () =>
        HttpResponse.json(paginated([grant({ scopes: ['sessions:read'] })])),
      ),
    )
    renderPanel()

    await screen.findByText(/Vous consultez les données de Lucas Démo/)

    // Seule la carte « Séances » reste un lien ; les trois autres sont grisées.
    const links = screen.getAllByRole('link')
    expect(links).toHaveLength(1)
    expect(links[0].getAttribute('href')).toBe('/app/sessions')
    // Explication du droit manquant (progression, équilibre, rapports).
    expect(screen.getAllByText(/non accordé par ce partage/)).toHaveLength(3)
  })

  it('404 : accès indisponible avec retour au tableau de bord', async () => {
    server.use(
      http.get(`${O}/api/v1/athletes/${ATHLETE.id}/`, () =>
        HttpResponse.json({ error: { code: 'not_found', message: 'Not found.' } }, { status: 404 }),
      ),
      http.get(`${O}/api/v1/access-grants/`, () => HttpResponse.json(paginated([]))),
    )
    renderPanel()

    expect(await screen.findByText('Accès indisponible')).toBeTruthy()
    const back = screen.getByRole('link', { name: 'Retour au tableau de bord' })
    expect(back.getAttribute('href')).toBe('/app/coach')
  })
})
