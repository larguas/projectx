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
const state = vi.hoisted(() => ({ user: null as SessionUser | null }))

vi.mock('@/features/authentication/useAuth', () => ({
  useAuth: () => ({
    status: 'authenticated' as const,
    user: state.user,
    isEmailVerified: true,
    login: vi.fn(),
    register: vi.fn(),
    logout: vi.fn(),
  }),
}))

const { InvitationsPanel } = await import('./InvitationsPanel')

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

const ATHLETE = {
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

function grant(overrides: Record<string, unknown> = {}) {
  return {
    id: 'grant-invite',
    athlete_id: ATHLETE.id,
    // `null` par défaut : l'en-tête de la carte affiche le repli neutre.
    athlete_display_name: null,
    granted_by_id: '99999999-9999-4999-8999-999999999999',
    grantee_type: 'coach',
    grantee_coach_id: '44444444-4444-4444-8444-444444444444',
    grantee_team_id: null,
    scopes: ['sessions:read'],
    status: 'pending',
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
  return renderWithProviders(
    [{ path: '/app/athletes/invitations', element: <InvitationsPanel /> }],
    {
      initialEntries: ['/app/athletes/invitations'],
    },
  )
}

describe('Invitations reçues (F07)', () => {
  beforeEach(() => {
    state.user = USER
  })

  it('liste les invitations pending, accepte et met à jour la liste', async () => {
    const invitation = grant()
    let acceptCalls = 0
    server.use(
      http.get(`${O}/api/v1/access-grants/`, () => {
        // Après l'invalidation, le partage est `active` : il disparaît de la section.
        return HttpResponse.json(paginated([invitation]))
      }),
      http.post(`${O}/api/v1/access-grants/:id/accept/`, () => {
        acceptCalls += 1
        invitation.status = 'active'
        return HttpResponse.json(invitation)
      }),
    )
    const user = userEvent.setup()
    renderPanel()

    expect(await screen.findByText('Lecture des séances d’entraînement')).toBeTruthy()
    // La valeur est rendue dans le même nœud que l'étiquette (« Expire le : … »).
    expect(screen.getByText(/Sans limite de durée/)).toBeTruthy()
    await user.click(screen.getByRole('button', { name: 'Accepter' }))

    await waitFor(() => expect(acceptCalls).toBe(1))
    // Invalidation : la liste est rechargée, l'invitation acceptée n'apparaît plus.
    expect(await screen.findByText('Aucune invitation pour le moment')).toBeTruthy()
  })

  it('liste les invitations pending, refuse et met à jour la liste', async () => {
    const invitation = grant()
    let denyCalls = 0
    server.use(
      http.get(`${O}/api/v1/access-grants/`, () => HttpResponse.json(paginated([invitation]))),
      http.post(`${O}/api/v1/access-grants/:id/deny/`, () => {
        denyCalls += 1
        invitation.status = 'denied'
        return HttpResponse.json(invitation)
      }),
    )
    const user = userEvent.setup()
    renderPanel()

    expect(await screen.findByText('Invitation reçue')).toBeTruthy()
    await user.click(screen.getByRole('button', { name: 'Refuser' }))

    await waitFor(() => expect(denyCalls).toBe(1))
    // Invalidation : la liste est rechargée, l'invitation refusée n'apparaît plus.
    expect(await screen.findByText('Aucune invitation pour le moment')).toBeTruthy()
  })

  it('affiche le nom du sportif dans l’en-tête de la carte ; repli neutre sinon', async () => {
    server.use(
      http.get(`${O}/api/v1/access-grants/`, () =>
        HttpResponse.json(
          paginated([
            grant({ id: 'g-named', athlete_display_name: 'Camille Sportif' }),
            grant({ id: 'g-unknown' }), // `athlete_display_name` null par défaut.
          ]),
        ),
      ),
    )
    renderPanel()

    expect(await screen.findByText('Invitation de Camille Sportif')).toBeTruthy()
    expect(screen.getByText('Invitation reçue')).toBeTruthy()
  })

  it('ne liste ni mes partages ni les partages déjà actifs', async () => {
    server.use(
      http.get(`${O}/api/v1/access-grants/`, () =>
        HttpResponse.json(
          paginated([
            grant({ id: 'g-mine', granted_by_id: USER.id }),
            grant({ id: 'g-active', status: 'active' }),
          ]),
        ),
      ),
    )
    renderPanel()

    expect(await screen.findByText('Aucune invitation pour le moment')).toBeTruthy()
  })

  it('invitation expirée : note dédiée, pas de bouton d’acceptation', async () => {
    server.use(
      http.get(`${O}/api/v1/access-grants/`, () =>
        HttpResponse.json(paginated([grant({ expires_at: '2026-01-01T00:00:00Z' })])),
      ),
    )
    renderPanel()

    expect(
      await screen.findByText('Cette invitation a expiré et ne peut plus être acceptée.'),
    ).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Accepter' })).toBeNull()
  })

  it('410 à l’acceptation : message dédié, pas de fuite brute', async () => {
    server.use(
      http.get(`${O}/api/v1/access-grants/`, () => HttpResponse.json(paginated([grant()]))),
      http.post(`${O}/api/v1/access-grants/:id/accept/`, () =>
        HttpResponse.json(
          { error: { code: 'grant_expired', message: 'Grant expired' } },
          { status: 410 },
        ),
      ),
    )
    const user = userEvent.setup()
    renderPanel()

    await screen.findByText('Lecture des séances d’entraînement')
    await user.click(screen.getByRole('button', { name: 'Accepter' }))

    expect(
      await screen.findByText(
        'Cette invitation a expiré. Demandez au sportif de créer un nouveau partage.',
      ),
    ).toBeTruthy()
    expect(screen.queryByText(/Grant expired/)).toBeNull()
  })

  it('403 au refus : message dédié neutre (acceptation comme refus), pas de fuite brute', async () => {
    server.use(
      http.get(`${O}/api/v1/access-grants/`, () => HttpResponse.json(paginated([grant()]))),
      http.post(`${O}/api/v1/access-grants/:id/deny/`, () =>
        HttpResponse.json(
          { error: { code: 'forbidden', message: 'Accès refusé.' } },
          { status: 403 },
        ),
      ),
    )
    const user = userEvent.setup()
    renderPanel()

    await screen.findByText('Invitation reçue')
    await user.click(screen.getByRole('button', { name: 'Refuser' }))

    expect(await screen.findByText('Vous ne pouvez pas traiter cette invitation.')).toBeTruthy()
    // Le message brut du serveur n’apparaît jamais.
    expect(screen.queryByText('Accès refusé.')).toBeNull()
  })

  it('404 au refus : message dédié, pas de fuite brute', async () => {
    server.use(
      http.get(`${O}/api/v1/access-grants/`, () => HttpResponse.json(paginated([grant()]))),
      http.post(`${O}/api/v1/access-grants/:id/deny/`, () =>
        HttpResponse.json(
          { error: { code: 'not_found', message: 'Grant not found' } },
          { status: 404 },
        ),
      ),
    )
    const user = userEvent.setup()
    renderPanel()

    await screen.findByText('Invitation reçue')
    await user.click(screen.getByRole('button', { name: 'Refuser' }))

    expect(await screen.findByText('Cette invitation n’existe plus.')).toBeTruthy()
    expect(screen.queryByText(/Grant not found/)).toBeNull()
  })

  it('état d’erreur avec « Réessayer » qui recharge la liste', async () => {
    let listCalls = 0
    server.use(
      http.get(`${O}/api/v1/access-grants/`, () => {
        listCalls += 1
        if (listCalls === 1) {
          return HttpResponse.json({ error: { code: 'server', message: 'boom' } }, { status: 500 })
        }
        return HttpResponse.json(paginated([grant()]))
      }),
    )
    const user = userEvent.setup()
    renderPanel()

    expect(await screen.findByRole('alert')).toBeTruthy()
    await user.click(screen.getByRole('button', { name: 'Réessayer' }))
    expect(await screen.findByText('Lecture des séances d’entraînement')).toBeTruthy()
  })
})
