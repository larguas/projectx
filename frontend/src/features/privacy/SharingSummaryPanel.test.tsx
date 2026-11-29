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

const { SharingSummaryPanel } = await import('./SharingSummaryPanel')

const O = TEST_API_ORIGIN

const USER: SessionUser = {
  id: '11111111-1111-4111-8111-111111111111',
  email: 'athlete@demo.local',
  first_name: 'Awa',
  last_name: 'Sportive',
  is_active: true,
  date_joined: '2026-11-01T00:00:00Z',
  email_verified_at: '2026-11-01T00:00:00Z',
  photo: null,
  locale: 'fr',
  timezone: 'Europe/Paris',
}

const COACH = {
  id: '44444444-4444-4444-8444-444444444444',
  organization_name: 'Studio Performance',
  bio: 'Préparateur physique.',
  created_at: '2026-01-01T00:00:00Z',
  updated_at: '2026-01-01T00:00:00Z',
}

function grant(overrides: Record<string, unknown> = {}) {
  return {
    id: 'grant-0001',
    athlete_id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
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
  return renderWithProviders([{ path: '/app/privacy', element: <SharingSummaryPanel /> }], {
    initialEntries: ['/app/privacy'],
  })
}

describe('Qui peut voir mes données (F20)', () => {
  beforeEach(() => {
    state.emailVerified = true
  })

  it('liste uniquement mes partages encore en cours (pending/active)', async () => {
    const active = grant({ id: 'g-active' })
    const pending = grant({ id: 'g-pending', status: 'pending' })
    const revoked = grant({ id: 'g-revoked', status: 'revoked' })
    server.use(
      http.get(`${O}/api/v1/access-grants/`, () =>
        HttpResponse.json(paginated([active, pending, revoked])),
      ),
      http.get(`${O}/api/v1/coaches/:id/`, () => HttpResponse.json(COACH)),
    )
    renderPanel()

    // Le rendu affiche la ligne (desktop) ET la carte mobile : chaque texte
    // apparaît deux fois.
    expect((await screen.findAllByText('Studio Performance')).length).toBeGreaterThanOrEqual(1)
    expect(screen.getAllByText('Actif').length).toBeGreaterThanOrEqual(1)
    expect(screen.getAllByText('En attente').length).toBeGreaterThanOrEqual(1)
    // Le partage révoqué n'apparaît pas.
    expect(screen.queryByText('Révoqué')).toBeNull()
  })

  it('e-mail non vérifié : le message s’affiche, la liste reste lisible', async () => {
    state.emailVerified = false
    server.use(
      http.get(`${O}/api/v1/access-grants/`, () => HttpResponse.json(paginated([grant()]))),
      http.get(`${O}/api/v1/coaches/:id/`, () => HttpResponse.json(COACH)),
    )
    renderPanel()

    expect(await screen.findByText('Adresse e-mail non vérifiée')).toBeTruthy()
    expect((await screen.findAllByText('Studio Performance')).length).toBeGreaterThanOrEqual(1)
  })

  it('révocation : confirmation, POST et mise à jour de la liste', async () => {
    const live = grant({ id: 'g-live' })
    let revokeCalls = 0
    server.use(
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

    await screen.findAllByText('Studio Performance')
    await user.click(screen.getAllByRole('button', { name: 'Révoquer' })[0])
    expect(await screen.findByText('Révoquer ce partage ?')).toBeTruthy()
    await user.click(screen.getByRole('button', { name: 'Révoquer le partage' }))

    await waitFor(() => expect(revokeCalls).toBe(1))
    // Invalidation : le révoqué disparaît de la liste par défaut (pending/active).
    await waitFor(() =>
      expect(screen.queryAllByRole('button', { name: 'Révoquer' }).length).toBe(0),
    )
  })

  it('état vide sans aucun partage', async () => {
    server.use(http.get(`${O}/api/v1/access-grants/`, () => HttpResponse.json(paginated([]))))
    renderPanel()

    expect(await screen.findByText('Aucune autorisation')).toBeTruthy()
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
      http.get(`${O}/api/v1/coaches/:id/`, () => HttpResponse.json(COACH)),
    )
    const user = userEvent.setup()
    renderPanel()

    expect(await screen.findByRole('alert')).toBeTruthy()
    await user.click(screen.getByRole('button', { name: 'Réessayer' }))
    expect((await screen.findAllByText('Studio Performance')).length).toBeGreaterThanOrEqual(1)
  })
})
