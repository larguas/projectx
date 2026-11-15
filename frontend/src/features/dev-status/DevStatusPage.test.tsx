import { http, HttpResponse } from 'msw'
import { screen, within } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { TEST_API_ORIGIN } from '@/test/api-origin'
import { renderWithProviders } from '@/test/render'
import { server } from '@/test/server'

// Le client API résout sa base depuis `VITE_API_BASE_URL` au chargement du module ;
// on la pointe vers une origine absolue interceptable par MSW avant d'importer l'app.
vi.stubEnv('VITE_API_BASE_URL', TEST_API_ORIGIN)

const { DevStatusPage } = await import('@/features/dev-status/DevStatusPage')

const O = TEST_API_ORIGIN

/** Backend de dev : tout est présent sauf `sessions` (absent) et `devices` (erreur). */
function mockBackend() {
  server.use(
    http.get(`${O}/api/v1/health/`, () =>
      HttpResponse.json({ status: 'ok', checks: { app: 'ok', database: 'ok', redis: 'ok' } }),
    ),
    http.get(`${O}/api/schema/`, () => HttpResponse.json({ info: { version: '1.0.0' } })),
    http.get(`${O}/api/v1/protocol/`, () => new HttpResponse(null, { status: 404 })),
    http.get(`${O}/api/v1/users/me/`, () => new HttpResponse(null, { status: 401 })),
    http.get(`${O}/api/v1/athletes/`, () => HttpResponse.json({ results: [] })),
    http.get(`${O}/api/v1/coaches/`, () => HttpResponse.json({ results: [] })),
    http.get(`${O}/api/v1/access-grants/`, () => HttpResponse.json({ results: [] })),
    http.get(`${O}/api/v1/devices/`, () => new HttpResponse(null, { status: 500 })),
    http.get(`${O}/api/v1/device-models/`, () => HttpResponse.json({ results: [] })),
    http.get(`${O}/api/v1/exercises/`, () => HttpResponse.json({ results: [] })),
    http.get(`${O}/api/v1/muscles/`, () => HttpResponse.json({ results: [] })),
    http.get(`${O}/api/v1/workouts/`, () => HttpResponse.json({ results: [] })),
    http.get(`${O}/api/v1/setups/`, () => HttpResponse.json({ results: [] })),
    http.get(`${O}/api/v1/sessions/`, () => new HttpResponse(null, { status: 404 })),
  )
}

function renderPage() {
  return renderWithProviders([{ path: '/_dev/status', element: <DevStatusPage /> }], {
    initialEntries: ['/_dev/status'],
  })
}

describe('page d’état de dev (/_dev/status)', () => {
  it('affiche la santé, les versions et la carte des endpoints', async () => {
    mockBackend()
    renderPage()

    expect(await screen.findByText('État de la pile de dev')).toBeTruthy()
    // Checks du health, version du schéma, protocole absent (attend l'arrivée des données).
    expect(await screen.findByText('1.0.0')).toBeTruthy()
    expect(await screen.findAllByText('Absent')).toHaveLength(2) // sessions + protocole
    expect(screen.getByText('Erreur')).toBeTruthy() // devices (500)
    expect(screen.getAllByText('Présent').length).toBeGreaterThanOrEqual(10)
    // Non connecté sans jeton.
    expect(screen.getByText(/Non connecté/)).toBeTruthy()

    // La ligne « Séances » est bien classée absente dans le tableau.
    const table = screen.getByRole('table')
    const sessionsRow = within(table).getByRole('row', { name: /Séances/ })
    expect(within(sessionsRow).getByText('Absent')).toBeTruthy()
  })

  it('sonde les endpoints protégés avec le jeton fourni et affiche l’utilisateur', async () => {
    let seenAuthorization: string | null = null
    server.use(
      http.get(`${O}/api/v1/health/`, () =>
        HttpResponse.json({ status: 'ok', checks: { app: 'ok', database: 'ok', redis: 'ok' } }),
      ),
      http.get(`${O}/api/schema/`, () => new HttpResponse(null, { status: 404 })),
      http.get(`${O}/api/v1/protocol/`, () => new HttpResponse(null, { status: 404 })),
      http.get(`${O}/api/v1/users/me/`, ({ request }) => {
        seenAuthorization = request.headers.get('authorization')
        return HttpResponse.json({
          id: 'u-1',
          email: 'athlete@demo.local',
          first_name: 'Ana',
          last_name: 'Athlète',
          is_active: true,
          date_joined: '2026-01-01T00:00:00Z',
        })
      }),
      http.get(`${O}/api/v1/athletes/`, () => HttpResponse.json({ results: [] })),
      http.get(`${O}/api/v1/coaches/`, () => HttpResponse.json({ results: [] })),
      http.get(`${O}/api/v1/access-grants/`, () => HttpResponse.json({ results: [] })),
      http.get(`${O}/api/v1/devices/`, () => HttpResponse.json({ results: [] })),
      http.get(`${O}/api/v1/device-models/`, () => HttpResponse.json({ results: [] })),
      http.get(`${O}/api/v1/exercises/`, () => HttpResponse.json({ results: [] })),
      http.get(`${O}/api/v1/muscles/`, () => HttpResponse.json({ results: [] })),
      http.get(`${O}/api/v1/workouts/`, () => HttpResponse.json({ results: [] })),
      http.get(`${O}/api/v1/setups/`, () => HttpResponse.json({ results: [] })),
      http.get(`${O}/api/v1/sessions/`, () => HttpResponse.json({ results: [] })),
    )

    window.localStorage.setItem('emg.dev.token', 'jeton-de-test')
    renderPage()

    expect(await screen.findByText('athlete@demo.local')).toBeTruthy()
    expect(seenAuthorization).toBe('Bearer jeton-de-test')
  })
})
