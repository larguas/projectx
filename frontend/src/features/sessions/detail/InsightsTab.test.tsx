import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { http, HttpResponse } from 'msw'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { components } from '@/api/schema'
import { TEST_API_ORIGIN } from '@/test/api-origin'
import { renderWithProviders } from '@/test/render'
import { server } from '@/test/server'

vi.stubEnv('VITE_API_BASE_URL', TEST_API_ORIGIN)

const deps = vi.hoisted(() => ({
  muscles: null as components['schemas']['Muscle'][] | null,
}))

vi.mock('@/features/exercises/useMuscleCatalog', () => ({
  useMuscleCatalog: () => ({
    data: deps.muscles ? { muscles: deps.muscles, groups: [] } : undefined,
  }),
}))

const { InsightsTab } = await import('./InsightsTab')
const { MOCK_MUSCLES, sessionInsightsFixture } = await import('@/features/insights/fixtures')

const O = TEST_API_ORIGIN
const SESSION_ID = 'd79d9adb-359c-4679-8a7e-1cb0178916b9'
const INSIGHTS_URL = `${O}/api/v1/sessions/${SESSION_ID}/insights/`

function renderTab() {
  return renderWithProviders([{ path: '*', element: <InsightsTab sessionId={SESSION_ID} /> }])
}

beforeEach(() => {
  deps.muscles = MOCK_MUSCLES
  // Assistant absent dans ces tests : l'onglet doit rester utilisable sans lui.
  server.use(
    http.get(`${O}/api/v1/assistant/`, () =>
      HttpResponse.json({ error: { code: 'not_found', message: 'x' } }, { status: 404 }),
    ),
  )
})

afterEach(() => {
  deps.muscles = null
})

describe('InsightsTab — chargement et rendu', () => {
  it('squelettes puis 5 cartes dans l’ordre du contrat + version de l’algorithme', async () => {
    server.use(http.get(INSIGHTS_URL, () => HttpResponse.json(sessionInsightsFixture())))

    renderTab()
    // Pendant le chargement : squelettes, pas encore d’en-tête.
    expect(screen.queryByRole('heading', { name: 'Insights' })).not.toBeInTheDocument()
    expect(await screen.findByText(/Version de l’algorithme 1\.0\.0/)).toBeInTheDocument()

    // Ordre fixe : muscle → movement → fatigue → balance → progress.
    const headings = screen.getAllByRole('heading', { level: 3 }).map((h) => h.textContent)
    expect(headings).toEqual([
      'Activité musculaire',
      'Mouvement',
      'Indicateur de fatigue',
      'Équilibre gauche/droite',
      'Progression vs séance précédente',
    ])

    // Réserves du backend visibles (CaveatList), assistant absent → rien.
    expect(screen.getByText(/Aucune calibration applicable/i)).toBeInTheDocument()
    expect(screen.queryByText('Assistant')).not.toBeInTheDocument()
  })
})

describe('InsightsTab — états sans données', () => {
  it('409 session_not_completed : message dédié, pas d’erreur technique', async () => {
    server.use(
      http.get(INSIGHTS_URL, () =>
        HttpResponse.json(
          { error: { code: 'session_not_completed', message: 'La séance n’est pas terminée.' } },
          { status: 409 },
        ),
      ),
    )

    renderTab()
    expect(
      await screen.findByText(/les insights seront disponibles une fois l’analyse effectuée/i),
    ).toBeInTheDocument()
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })

  it('404 no_run : message dédié', async () => {
    server.use(
      http.get(INSIGHTS_URL, () =>
        HttpResponse.json(
          { error: { code: 'no_run', message: 'Aucune analyse.' } },
          { status: 404 },
        ),
      ),
    )

    renderTab()
    expect(
      await screen.findByText(/Aucune analyse disponible pour cette séance/i),
    ).toBeInTheDocument()
  })

  it('erreur inattendue : état d’erreur + « Réessayer » qui réussit', async () => {
    let fail = true
    server.use(
      http.get(INSIGHTS_URL, () =>
        fail
          ? HttpResponse.json({ error: { code: 'internal_error', message: 'x' } }, { status: 500 })
          : HttpResponse.json(sessionInsightsFixture()),
      ),
    )

    renderTab()
    const user = userEvent.setup()
    expect(await screen.findByRole('alert')).toBeInTheDocument()
    fail = false
    await user.click(screen.getByRole('button', { name: 'Réessayer' }))

    await waitFor(() => expect(screen.getAllByRole('heading', { level: 3 }).length).toBe(5))
  })
})
