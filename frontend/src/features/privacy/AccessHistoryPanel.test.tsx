import { http, HttpResponse } from 'msw'
import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'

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

const { AccessHistoryPanel } = await import('./AccessHistoryPanel')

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

function event(overrides: Record<string, unknown> = {}) {
  return {
    id: 'evt-0001',
    actor: {
      id: USER.id,
      email: USER.email,
      first_name: USER.first_name,
      last_name: USER.last_name,
    },
    action: 'access_grant.created',
    target_type: 'athlete',
    target_id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
    athlete_id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
    ip: '192.168.1.42',
    user_agent: 'Mozilla/5.0 (Test)',
    metadata: { secret: 'should-never-be-rendered' },
    created_at: new Date().toISOString(),
    ...overrides,
  }
}

function paginated(results: object[], count = results.length) {
  return { count, next: null, previous: null, results }
}

function renderPanel() {
  state.user = USER
  return renderWithProviders([{ path: '/app/privacy/history', element: <AccessHistoryPanel /> }], {
    initialEntries: ['/app/privacy/history'],
  })
}

describe('Historique d’accès (F20)', () => {
  it('liste les événements du journal (action, acteur, cible, IP) — jamais les métadonnées', async () => {
    server.use(
      http.get(`${O}/api/v1/privacy/audit/`, () =>
        HttpResponse.json(
          paginated([event(), event({ id: 'evt-0002', action: 'export.requested', ip: null })]),
        ),
      ),
    )
    renderPanel()

    // Le rendu affiche la ligne (desktop) ET la carte mobile : chaque texte
    // apparaît deux fois.
    expect((await screen.findAllByText('access_grant.created')).length).toBeGreaterThanOrEqual(1)
    expect(screen.getAllByText('export.requested').length).toBeGreaterThanOrEqual(1)
    // Acteur = moi : le suffixe « (vous) » est ajouté.
    expect((await screen.findAllByText(/Awa Sportive/)).length).toBeGreaterThanOrEqual(1)
    expect(screen.getAllByText(/vous/i).length).toBeGreaterThanOrEqual(1)
    // Cible et IP affichées.
    expect(screen.getAllByText('athlete').length).toBeGreaterThanOrEqual(1)
    expect(screen.getAllByText('192.168.1.42').length).toBeGreaterThanOrEqual(1)
    // Métadonnées sensibles évitées.
    expect(screen.queryByText('should-never-be-rendered')).toBeNull()
  })

  it('le filtre « Moi » envoie actor=me au backend', async () => {
    const seen: string[] = []
    server.use(
      http.get(`${O}/api/v1/privacy/audit/`, ({ request }) => {
        seen.push(new URL(request.url).searchParams.get('actor') ?? '')
        return HttpResponse.json(paginated([event()]))
      }),
    )
    const user = userEvent.setup()
    renderPanel()
    await screen.findAllByText('access_grant.created')

    await user.click(screen.getByRole('combobox', { name: 'Acteur' }))
    await user.click(await screen.findByRole('option', { name: 'Moi' }))

    await waitFor(() => expect(seen).toContain('me'))
  })

  it('état vide : message + action vers le partage', async () => {
    server.use(http.get(`${O}/api/v1/privacy/audit/`, () => HttpResponse.json(paginated([]))))
    renderPanel()

    expect(await screen.findByText('Aucun accès enregistré')).toBeTruthy()
    expect(screen.getByRole('link', { name: /Voir mes partages/ })).toBeTruthy()
  })

  it('état d’erreur avec « Réessayer »', async () => {
    let calls = 0
    server.use(
      http.get(`${O}/api/v1/privacy/audit/`, () => {
        calls += 1
        if (calls === 1) {
          return HttpResponse.json({ error: { code: 'server', message: 'boom' } }, { status: 500 })
        }
        return HttpResponse.json(paginated([event()]))
      }),
    )
    const user = userEvent.setup()
    renderPanel()

    expect(await screen.findByRole('alert')).toBeTruthy()
    await user.click(screen.getByRole('button', { name: 'Réessayer' }))
    expect((await screen.findAllByText('access_grant.created')).length).toBeGreaterThanOrEqual(1)
  })
})
