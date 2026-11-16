import { QueryClient } from '@tanstack/react-query'
import { http, HttpResponse } from 'msw'
import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { queryKeys } from '@/api/queryKeys'
import { TEST_API_ORIGIN } from '@/test/api-origin'
import { renderWithProviders } from '@/test/render'
import { server } from '@/test/server'
import { useActiveAthleteStore } from '@/stores/activeAthleteStore'

vi.stubEnv('VITE_API_BASE_URL', TEST_API_ORIGIN)

const { ViewingAthleteBanner } = await import('./ViewingAthleteBanner')

const O = TEST_API_ORIGIN

const OWN = {
  id: '11111111-1111-4111-8111-111111111111',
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

const SHARED = {
  ...OWN,
  id: '22222222-2222-4222-8222-222222222222',
  email: null,
  sport: 'Football',
}

function mockAthletes(athletes: object[] = [OWN, SHARED]) {
  server.use(
    http.get(`${O}/api/v1/athletes/`, () =>
      HttpResponse.json({ count: athletes.length, next: null, previous: null, results: athletes }),
    ),
  )
}

/** Rend la bannière avec un client de requêtes partagé (pour attendre le chargement). */
function renderBanner() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  renderWithProviders([{ path: '/app', element: <ViewingAthleteBanner /> }], {
    initialEntries: ['/app'],
    queryClient,
  })
  return queryClient
}

async function waitLoaded(queryClient: QueryClient) {
  await waitFor(() =>
    expect(queryClient.getQueryData(queryKeys.athletes.authorized())).toBeTruthy(),
  )
}

describe('bannière « vous consultez les données de… » (F07)', () => {
  beforeEach(() => {
    useActiveAthleteStore.setState({ activeAthleteId: null })
  })

  it('n’apparaît pas quand on consulte ses propres données', async () => {
    mockAthletes()
    const queryClient = renderBanner()

    await waitLoaded(queryClient)
    expect(screen.queryByRole('status')).toBeNull()
  })

  it('s’affiche pour un athlète partagé et permet de revenir à ses propres données', async () => {
    useActiveAthleteStore.setState({ activeAthleteId: SHARED.id })
    mockAthletes()
    const user = userEvent.setup()
    renderBanner()

    expect(await screen.findByRole('status')).toBeTruthy()
    expect(screen.getByText('Vous consultez les données de Football.')).toBeTruthy()

    await user.click(screen.getByRole('button', { name: 'Revenir à mes données' }))
    expect(useActiveAthleteStore.getState().activeAthleteId).toBeNull()
    // La bannière disparaît.
    expect(screen.queryByRole('status')).toBeNull()
  })

  it('n’apparaît pas si l’athlète persisté n’est plus dans la liste (partage révoqué)', async () => {
    useActiveAthleteStore.setState({ activeAthleteId: SHARED.id })
    mockAthletes([OWN]) // le partage a été révoqué : plus de SHARED
    const queryClient = renderBanner()

    await waitLoaded(queryClient)
    expect(screen.queryByRole('status')).toBeNull()
  })
})
