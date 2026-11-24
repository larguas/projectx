import { http, HttpResponse } from 'msw'
import { screen, waitFor } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'

import { TEST_API_ORIGIN } from '@/test/api-origin'
import { renderWithProviders } from '@/test/render'
import { server } from '@/test/server'

vi.stubEnv('VITE_API_BASE_URL', TEST_API_ORIGIN)

// Import dynamique APRÈS le stub : le client d’API résout l’origine au chargement du module.
const { ReportsPanel } = await import('./ReportsPanel')

const O = TEST_API_ORIGIN
const ATHLETE_ID = 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee'
const SESSION_ID = 'c0000000-cccc-4ddd-8eee-ffffffffffff'
const REPORT_ID = 'd0000000-dddd-4eee-8fff-000000000001'

/** Liens vers le détail des rapports (nom accessible = date affichée, convention F10). */
function detailLinks(): HTMLAnchorElement[] {
  return (screen.getAllByRole('link') as HTMLAnchorElement[]).filter((l) =>
    l.getAttribute('href')?.startsWith('/app/reports/'),
  )
}

describe('ReportsPanel (F17)', () => {
  it('liste les rapports de l’athlète consulté (délégation à ReportsListPanel)', async () => {
    server.use(
      http.get(`${O}/api/v1/reports/`, ({ request }) => {
        expect(new URL(request.url).searchParams.get('athlete_id')).toBe(ATHLETE_ID)
        return HttpResponse.json({
          count: 1,
          next: null,
          previous: null,
          results: [
            {
              id: REPORT_ID,
              session_id: SESSION_ID,
              session_started_at: '2026-11-24T10:00:00Z',
              athlete_name: 'Camille Test',
              format: 'json',
              status: 'completed',
              created_at: '2026-11-24T12:00:00Z',
            },
          ],
        })
      }),
    )

    renderWithProviders(
      [{ path: '/app/reports', element: <ReportsPanel athleteId={ATHLETE_ID} /> }],
      { initialEntries: ['/app/reports'] },
    )

    await waitFor(() => expect(detailLinks()).toHaveLength(1))
    expect(screen.getByText('JSON')).toBeInTheDocument()
    expect(screen.getByText('Terminé')).toBeInTheDocument()
  })

  it('sans rapport : état vide lisible', async () => {
    server.use(
      http.get(`${O}/api/v1/reports/`, () =>
        HttpResponse.json({ count: 0, next: null, previous: null, results: [] }),
      ),
    )

    renderWithProviders(
      [{ path: '/app/reports', element: <ReportsPanel athleteId={ATHLETE_ID} /> }],
      { initialEntries: ['/app/reports'] },
    )

    expect(await screen.findByText('Aucun rapport')).toBeInTheDocument()
  })
})
