import { http, HttpResponse } from 'msw'
import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { Toaster } from '@/components/ui/sonner'
import type { SessionUser } from '@/features/authentication/sessionStore'
import { useSessionStore } from '@/features/authentication/sessionStore'
import { TEST_API_ORIGIN } from '@/test/api-origin'
import { renderWithProviders } from '@/test/render'
import { server } from '@/test/server'

vi.stubEnv('VITE_API_BASE_URL', TEST_API_ORIGIN)

const { CoachTeamsPanel } = await import('./CoachTeamsPanel')

const O = TEST_API_ORIGIN

/** Session simulée : le panneau lit l'id d'utilisateur depuis le store. */
const USER: SessionUser = {
  id: '11111111-1111-4111-8111-111111111111',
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

const TEAM = {
  id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
  name: 'Club Démo',
  owner_id: '99999999-9999-4999-8999-999999999999',
  owner_email: 'owner@demo.local',
  created_at: '2026-11-01T00:00:00Z',
  updated_at: '2026-11-01T00:00:00Z',
}

const OWNER_MEMBERSHIP = {
  id: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
  user_id: TEAM.owner_id,
  email: 'owner@demo.local',
  role: 'owner' as const,
  status: 'active' as const,
  created_at: '2026-11-01T00:00:00Z',
}

/** Ma propre adhésion à l'équipe : en attente → le bouton d'acceptation s'affiche. */
const MY_PENDING_MEMBERSHIP = {
  id: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
  user_id: USER.id,
  email: USER.email,
  role: 'coach' as const,
  status: 'pending' as const,
  created_at: '2026-11-02T00:00:00Z',
}

/** Profil coach du compte connecté (le panneau lit `useCoachActiveGrants`). */
const COACH_PROFILE = { id: 'f0000000-0000-4000-8000-f00000000001' }

/** Partage actif adressé à l'équipe (sportif → équipe). */
const TEAM_GRANT = {
  id: 'dddddddd-dddd-4ddd-8ddd-dddddddddddd',
  athlete_id: 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee',
  athlete_display_name: 'Lucas Haltérophile',
  granted_by_id: 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee',
  grantee_type: 'team' as const,
  grantee_coach_id: '',
  grantee_team_id: TEAM.id,
  scopes: ['sessions:read', 'analytics:read'],
  status: 'active' as const,
  granted_at: null,
  revoked_at: null,
  expires_at: null,
  created_at: '2026-11-01T00:00:00Z',
}

function paginated(results: object[]) {
  return { count: results.length, next: null, previous: null, results }
}

function renderPanel() {
  useSessionStore.getState().setUser(USER)
  return renderWithProviders(
    [
      {
        path: '/app/coach/teams',
        element: (
          <>
            <CoachTeamsPanel />
            <Toaster />
          </>
        ),
      },
    ],
    { initialEntries: ['/app/coach/teams'] },
  )
}

beforeEach(() => {
  useSessionStore.getState().clear()
  // Le panneau lit les partages via `useCoachActiveGrants`, qui attend le profil.
  server.use(http.get(`${O}/api/v1/coaches/me/`, () => HttpResponse.json(COACH_PROFILE)))
})

describe('Espace coach — équipes (F16)', () => {
  it('liste mon équipe avec ses membres, rôles et l’accès de l’équipe', async () => {
    server.use(
      http.get(`${O}/api/v1/teams/`, () => HttpResponse.json(paginated([TEAM]))),
      http.get(`${O}/api/v1/teams/${TEAM.id}/members/`, () =>
        HttpResponse.json(paginated([OWNER_MEMBERSHIP, MY_PENDING_MEMBERSHIP])),
      ),
      http.get(`${O}/api/v1/access-grants/`, () => HttpResponse.json(paginated([TEAM_GRANT]))),
    )
    renderPanel()

    // Équipe + propriétaire.
    expect(await screen.findByText('Club Démo')).toBeInTheDocument()
    expect(screen.getByText(/Propriétaire : owner@demo\.local/)).toBeInTheDocument()
    // Membres : e-mails, badges de rôle et libellés de statut.
    expect(screen.getByText('owner@demo.local')).toBeInTheDocument()
    expect(screen.getByText('coach@demo.local')).toBeInTheDocument()
    expect(screen.getByText('Propriétaire')).toBeInTheDocument()
    expect(screen.getByText('Coach')).toBeInTheDocument()
    expect(screen.getByText('Membre actif')).toBeInTheDocument()
    expect(screen.getByText('En attente d’acceptation')).toBeInTheDocument()
    // Accès de l'équipe : sportif + scopes en langage clair.
    expect(screen.getByText('Lucas Haltérophile')).toBeInTheDocument()
    expect(screen.getByText(/Lecture des séances/)).toBeInTheDocument()
    expect(screen.getByText(/Lecture des résultats/)).toBeInTheDocument()
    // Mon adhésion en attente → bouton d'acceptation actif.
    expect(screen.getByRole('button', { name: 'Accepter l’invitation' })).toBeEnabled()
  })

  it('accepte une adhésion en attente : toast + rechargement de la liste des équipes', async () => {
    let teamsCalls = 0
    server.use(
      http.get(`${O}/api/v1/teams/`, () => {
        teamsCalls += 1
        return HttpResponse.json(paginated([TEAM]))
      }),
      http.get(`${O}/api/v1/teams/${TEAM.id}/members/`, () =>
        HttpResponse.json(paginated([OWNER_MEMBERSHIP, MY_PENDING_MEMBERSHIP])),
      ),
      http.get(`${O}/api/v1/access-grants/`, () => HttpResponse.json(paginated([TEAM_GRANT]))),
      http.post(`${O}/api/v1/teams/${TEAM.id}/members/accept/`, () =>
        HttpResponse.json({ ...MY_PENDING_MEMBERSHIP, status: 'active' }),
      ),
    )
    const user = userEvent.setup()
    renderPanel()

    await user.click(await screen.findByRole('button', { name: 'Accepter l’invitation' }))

    // Toast de succès + invalidation → la liste des équipes est rechargée.
    expect(await screen.findByText('Vous avez rejoint l’équipe.')).toBeInTheDocument()
    await waitFor(() => expect(teamsCalls).toBeGreaterThanOrEqual(2))
  })

  it('affiche l’état vide sans équipe', async () => {
    server.use(
      http.get(`${O}/api/v1/teams/`, () => HttpResponse.json(paginated([]))),
      http.get(`${O}/api/v1/access-grants/`, () => HttpResponse.json(paginated([]))),
    )
    renderPanel()

    expect(await screen.findByText('Aucune équipe')).toBeInTheDocument()
  })

  it('affiche l’état erreur avec « Réessayer » si la liste des équipes échoue', async () => {
    server.use(
      http.get(`${O}/api/v1/teams/`, () =>
        HttpResponse.json({ error: 'server_error' }, { status: 500 }),
      ),
      http.get(`${O}/api/v1/access-grants/`, () => HttpResponse.json(paginated([]))),
    )
    renderPanel()

    expect(await screen.findByRole('alert')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Réessayer' })).toBeInTheDocument()
  })
})
