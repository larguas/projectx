import { http, HttpResponse } from 'msw'
import { screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { athleteProfile, OWN_ATHLETE_ID, paginated } from '@/features/dashboard/fixtures'
import { TEST_API_ORIGIN } from '@/test/api-origin'
import { renderWithProviders } from '@/test/render'
import { server } from '@/test/server'
import { useActiveAthleteStore } from '@/stores/activeAthleteStore'

vi.stubEnv('VITE_API_BASE_URL', TEST_API_ORIGIN)

// Import dynamique APRÈS le stub : le client d’API résout l’origine au chargement du module.
const { ReportsPage } = await import('./ReportsPage')

const O = TEST_API_ORIGIN
const SESSION_ID = 'c0000000-cccc-4ddd-8eee-ffffffffffff'

/** Liens vers le détail des rapports (nom accessible = date affichée, convention F10). */
function detailLinks(): HTMLAnchorElement[] {
  return (screen.getAllByRole('link') as HTMLAnchorElement[]).filter((l) =>
    l.getAttribute('href')?.startsWith('/app/reports/'),
  )
}

function renderPage() {
  return renderWithProviders([{ path: '/app/reports', element: <ReportsPage /> }], {
    initialEntries: ['/app/reports'],
  })
}

describe('ReportsPage (F17)', () => {
  beforeEach(() => {
    useActiveAthleteStore.setState({ activeAthleteId: null })
  })

  it('sans athlète : invitation à en sélectionner un, aucune requête de rapports', async () => {
    server.use(http.get(`${O}/api/v1/athletes/`, () => HttpResponse.json(paginated([]))))

    renderPage()

    expect(await screen.findByText('Aucun sportif sélectionné')).toBeInTheDocument()
    expect(
      screen.getByText(
        'Sélectionnez un sportif dans la barre supérieure pour consulter ses rapports.',
      ),
    ).toBeInTheDocument()
  })

  it('avec le propre profil : liste des rapports de l’athlète consulté', async () => {
    let seenAthleteId: string | null = null
    server.use(
      http.get(`${O}/api/v1/athletes/`, () => HttpResponse.json(paginated([athleteProfile()]))),
      http.get(`${O}/api/v1/reports/`, ({ request }) => {
        seenAthleteId = new URL(request.url).searchParams.get('athlete_id')
        return HttpResponse.json({
          count: 1,
          next: null,
          previous: null,
          results: [
            {
              id: 'd0000000-dddd-4eee-8fff-000000000001',
              session_id: SESSION_ID,
              session_started_at: '2026-11-24T10:00:00Z',
              athlete_name: 'Camille Dubois',
              format: 'json',
              status: 'completed',
              created_at: '2026-11-24T12:00:00Z',
            },
          ],
        })
      }),
    )

    renderPage()

    await waitFor(() => expect(detailLinks()).toHaveLength(1))
    expect(seenAthleteId).toBe(OWN_ATHLETE_ID)
  })
})
