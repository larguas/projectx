import { http, HttpResponse } from 'msw'
import { screen, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { renderWithProviders } from '@/test/render'
import { server } from '@/test/server'

vi.stubEnv('VITE_API_BASE_URL', 'http://localhost')

// Import dynamique APRÈS le stub : le client d'API résout l'origine au chargement du module.
const { SessionProgressBanner } = await import('./SessionProgressBanner')

const SESSION_ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
const O = 'http://localhost'

// État temps réel stubé : le bandeau ne crée pas de socket lui-même — la
// connexion est portée par le détail de la séance (testée côté hook).
const REALTIME_STUB = { status: 'connected' as const, fallbackActive: false, lastEvent: null }

function renderBanner(sessionStatus: string) {
  return renderWithProviders(
    [
      {
        path: '/app/sessions/:id',
        element: (
          <SessionProgressBanner
            sessionId={SESSION_ID}
            sessionStatus={sessionStatus}
            realtime={REALTIME_STUB}
          />
        ),
      },
    ],
    { initialEntries: [`/app/sessions/${SESSION_ID}`] },
  )
}

describe('SessionProgressBanner (F18)', () => {
  afterEach(() => {
    server.resetHandlers()
  })

  it('séance en cours : affiche les compteurs cumulés d’ingestion', async () => {
    server.use(
      http.get(`${O}/api/v1/sessions/${SESSION_ID}/ingestion/`, () =>
        HttpResponse.json({
          session_id: SESSION_ID,
          status: 'recording',
          streams: [
            {
              device_id: 'device-1',
              data_type: 'emg_1',
              blocks_received: 12,
              last_sequence: 11,
              declared_dropped_samples: 0,
              last_received_at: '2026-11-25T10:00:00Z',
              missing_sequences: [],
              n_segments: 1,
              sealed_segments: 0,
              clock_offset_ms: null,
              warnings: [],
            },
            {
              device_id: 'device-2',
              data_type: 'imu_1',
              blocks_received: 5,
              last_sequence: 4,
              declared_dropped_samples: 0,
              last_received_at: '2026-11-25T10:00:00Z',
              missing_sequences: [7, 8],
              n_segments: 1,
              sealed_segments: 1,
              clock_offset_ms: null,
              warnings: [],
            },
          ],
        }),
      ),
    )

    renderBanner('recording')

    expect(await screen.findByText('Séance en cours')).toBeInTheDocument()
    expect(await screen.findByText(/17 bloc\(s\) reçu\(s\)/)).toBeInTheDocument()
    expect(await screen.findByText(/2 trou\(s\)/)).toBeInTheDocument()
    expect(screen.getByTestId('session-progress-banner')).toBeInTheDocument()
  })

  it('séance terminée : montre l’analyse en cours', async () => {
    server.use(
      http.get(`${O}/api/v1/sessions/${SESSION_ID}/analytics/runs/`, () =>
        HttpResponse.json([
          {
            id: 'run-1',
            session_id: SESSION_ID,
            status: 'running',
            algorithm_version: 'v1.0.0',
            created_at: '2026-11-25T10:00:00Z',
            results: [],
          },
        ]),
      ),
    )

    renderBanner('completed')

    expect(await screen.findByText(/Analyse en cours/)).toBeInTheDocument()
  })

  it('séance terminée : badge honnête « Analyse terminée » (jamais « en direct »)', async () => {
    server.use(
      http.get(`${O}/api/v1/sessions/${SESSION_ID}/analytics/runs/`, () =>
        HttpResponse.json([
          {
            id: 'run-1',
            session_id: SESSION_ID,
            status: 'succeeded',
            algorithm_version: 'v1.0.0',
            created_at: '2026-11-25T10:00:00Z',
            results: [],
          },
        ]),
      ),
    )

    renderBanner('completed')

    const banner = await screen.findByTestId('session-progress-banner')
    expect(await screen.findByText('Analyse terminée')).toBeInTheDocument()
    // Le badge n'annonce pas « en direct » : le run est figé.
    expect(within(banner).queryByText('En direct')).not.toBeInTheDocument()
    // Le badge porte l'état terminal honnête de la séance.
    expect(within(banner).getByText('Séance terminée')).toBeInTheDocument()
  })

  it('séance terminée : badge honnête « Échec de l’analyse » (jamais « en direct »)', async () => {
    server.use(
      http.get(`${O}/api/v1/sessions/${SESSION_ID}/analytics/runs/`, () =>
        HttpResponse.json([
          {
            id: 'run-1',
            session_id: SESSION_ID,
            status: 'failed',
            algorithm_version: 'v1.0.0',
            created_at: '2026-11-25T10:00:00Z',
            results: [],
          },
        ]),
      ),
    )

    renderBanner('completed')

    const banner = await screen.findByTestId('session-progress-banner')
    expect(await screen.findByText(/Échec de l.analyse/)).toBeInTheDocument()
    expect(within(banner).queryByText('En direct')).not.toBeInTheDocument()
    expect(within(banner).getByText('Séance terminée')).toBeInTheDocument()
  })

  it('séance terminée : affiche « Analyse terminée » avec un lien vers les résultats', async () => {
    server.use(
      http.get(`${O}/api/v1/sessions/${SESSION_ID}/analytics/runs/`, () =>
        HttpResponse.json([
          {
            id: 'run-1',
            session_id: SESSION_ID,
            status: 'succeeded',
            algorithm_version: 'v1.0.0',
            created_at: '2026-11-25T10:00:00Z',
            results: [],
          },
        ]),
      ),
    )

    renderBanner('completed')

    expect(await screen.findByText('Analyse terminée')).toBeInTheDocument()
    const resultsLink = await screen.findByRole('button', { name: /voir les résultats/ })
    expect(resultsLink).toBeInTheDocument()
  })
})
