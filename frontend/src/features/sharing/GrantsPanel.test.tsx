import { http, HttpResponse } from 'msw'
import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { TEST_API_ORIGIN } from '@/test/api-origin'
import { renderWithProviders } from '@/test/render'
import { server } from '@/test/server'
import type { SessionUser } from '@/features/authentication/sessionStore'

vi.stubEnv('VITE_API_BASE_URL', TEST_API_ORIGIN)

/** État simulé de `useAuth`, partagé avec le mock hoisté. */
const state = vi.hoisted(() => ({
  user: null as SessionUser | null,
  emailVerified: true,
}))

vi.mock('@/features/authentication/useAuth', () => ({
  useAuth: () => ({
    status: 'authenticated' as const,
    user: state.user,
    isEmailVerified: state.emailVerified,
    login: vi.fn(),
    register: vi.fn(),
    logout: vi.fn(),
  }),
}))

const { GrantsPanel } = await import('./GrantsPanel')

const O = TEST_API_ORIGIN

const USER: SessionUser = {
  id: '11111111-1111-4111-8111-111111111111',
  email: 'athlete@demo.local',
  first_name: 'Sportif',
  last_name: 'Démo',
  is_active: true,
  date_joined: '2026-11-01T00:00:00Z',
  email_verified_at: '2026-11-01T00:00:00Z',
  photo: null,
  locale: 'fr',
  timezone: 'Europe/Paris',
}

/** Profil sportif propre (e-mail renseigné) : requis pour créer un partage. */
const OWN = {
  id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
  email: 'athlete@demo.local',
  date_of_birth: '1990-01-01',
  sex: 'male',
  height_cm: 180,
  weight_kg: 80,
  dominant_side: 'right',
  sport: 'Rugby',
  notes: null,
  created_at: '2026-01-01T00:00:00Z',
  updated_at: '2026-01-01T00:00:00Z',
}

const COACH = {
  id: '44444444-4444-4444-8444-444444444444',
  organization_name: 'Studio Performance',
  bio: 'Préparateur physique.',
  created_at: '2026-01-01T00:00:00Z',
  updated_at: '2026-01-01T00:00:00Z',
}

const TEAM = {
  id: '55555555-5555-4555-8555-555555555555',
  name: 'Équipe Démo',
  owner_id: USER.id,
  owner_email: USER.email,
  created_at: '2026-01-01T00:00:00Z',
  updated_at: '2026-01-01T00:00:00Z',
}

function grant(overrides: Record<string, unknown> = {}) {
  return {
    id: 'grant-0001',
    athlete_id: OWN.id,
    granted_by_id: USER.id,
    grantee_type: 'coach',
    grantee_coach_id: COACH.id,
    grantee_team_id: null,
    scopes: ['sessions:read'],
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
  state.user = USER
  return renderWithProviders([{ path: '/app/athletes/sharing', element: <GrantsPanel /> }], {
    initialEntries: ['/app/athletes/sharing'],
  })
}

describe('Mes autorisations (F07)', () => {
  beforeEach(() => {
    state.emailVerified = true
  })

  it('liste seulement mes partages et résout les noms des destinataires', async () => {
    const coachGrant = grant({ id: 'g-coach', scopes: ['sessions:read', 'reports:read'] })
    const teamGrant = grant({
      id: 'g-team',
      grantee_type: 'team',
      grantee_coach_id: null,
      grantee_team_id: TEAM.id,
      status: 'pending',
      scopes: ['analytics:read'],
    })
    // Partage qui m'est adressé (coach) : il appartient à « Invitations reçues ».
    const incoming = grant({
      id: 'g-incoming',
      granted_by_id: '99999999-9999-4999-8999-999999999999',
      scopes: ['devices:read'],
    })
    server.use(
      http.get(`${O}/api/v1/athletes/`, () => HttpResponse.json(paginated([OWN]))),
      http.get(`${O}/api/v1/access-grants/`, () =>
        HttpResponse.json(paginated([coachGrant, teamGrant, incoming])),
      ),
      http.get(`${O}/api/v1/coaches/:id/`, () => HttpResponse.json(COACH)),
      http.get(`${O}/api/v1/teams/:id/`, () => HttpResponse.json(TEAM)),
    )
    renderPanel()

    expect(await screen.findByText('Studio Performance')).toBeTruthy()
    expect(screen.getByText('Équipe Démo')).toBeTruthy()
    // Statuts.
    expect(screen.getByText('Actif')).toBeTruthy()
    expect(screen.getByText('En attente')).toBeTruthy()
    // Scopes en langage clair (un scope distinct par partage pour rester lisible).
    expect(screen.getByText('Lecture des séances d’entraînement')).toBeTruthy()
    expect(screen.getByText('Lecture des rapports')).toBeTruthy()
    expect(screen.getByText('Lecture des résultats d’analyse')).toBeTruthy()
    // Types de destinataire.
    expect(screen.getByText('Coach')).toBeTruthy()
    expect(screen.getByText('Équipe')).toBeTruthy()
    // Le partage adressé à moi n’apparaît pas ici (scope distinctif absent).
    expect(screen.queryByText('Lecture des capteurs liés au sportif')).toBeNull()
  })

  it('e-mail non vérifié : pas de création, message dédié', async () => {
    state.emailVerified = false
    server.use(
      http.get(`${O}/api/v1/athletes/`, () => HttpResponse.json(paginated([OWN]))),
      http.get(`${O}/api/v1/access-grants/`, () => HttpResponse.json(paginated([]))),
    )
    renderPanel()

    expect(await screen.findByText('Adresse e-mail non vérifiée')).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Nouveau partage' })).toBeNull()
  })

  it('révocation : confirmation, POST et mise à jour de la liste', async () => {
    const live = grant({ id: 'g-live' })
    let revokeCalls = 0
    server.use(
      http.get(`${O}/api/v1/athletes/`, () => HttpResponse.json(paginated([OWN]))),
      http.get(`${O}/api/v1/access-grants/`, () => HttpResponse.json(paginated([live]))),
      http.get(`${O}/api/v1/coaches/:id/`, () => HttpResponse.json(COACH)),
      http.post(`${O}/api/v1/access-grants/:id/revoke/`, () => {
        revokeCalls += 1
        live.status = 'revoked'
        return HttpResponse.json(live)
      }),
    )
    const user = userEvent.setup()
    renderPanel()

    await screen.findByText('Studio Performance')
    await user.click(screen.getByRole('button', { name: 'Révoquer' }))
    expect(await screen.findByText('Révoquer ce partage ?')).toBeTruthy()
    await user.click(screen.getByRole('button', { name: 'Révoquer le partage' }))

    await waitFor(() => expect(revokeCalls).toBe(1))
    // Invalidation : la liste est rechargée, le partage révoqué n’est plus révocable.
    expect(await screen.findByText('Révoqué')).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Révoquer' })).toBeNull()
  })

  it('état vide sans aucun partage', async () => {
    server.use(
      http.get(`${O}/api/v1/athletes/`, () => HttpResponse.json(paginated([OWN]))),
      http.get(`${O}/api/v1/access-grants/`, () => HttpResponse.json(paginated([]))),
    )
    renderPanel()

    expect(await screen.findByText('Aucun partage pour le moment')).toBeTruthy()
  })

  it('état d’erreur avec « Réessayer » qui recharge la liste', async () => {
    let listCalls = 0
    server.use(
      http.get(`${O}/api/v1/athletes/`, () => HttpResponse.json(paginated([OWN]))),
      http.get(`${O}/api/v1/access-grants/`, () => {
        listCalls += 1
        if (listCalls === 1) {
          return HttpResponse.json({ error: { code: 'server', message: 'boom' } }, { status: 500 })
        }
        return HttpResponse.json(paginated([grant()]))
      }),
      http.get(`${O}/api/v1/coaches/:id/`, () => HttpResponse.json(COACH)),
    )
    const user = userEvent.setup()
    renderPanel()

    expect(await screen.findByRole('alert')).toBeTruthy()
    await user.click(screen.getByRole('button', { name: 'Réessayer' }))
    expect(await screen.findByText('Studio Performance')).toBeTruthy()
  })
})
