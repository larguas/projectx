/**
 * F14 — Tests de la carte équilibre gauche / droite (feature 12).
 *
 * Règles d'affichage vérifiées :
 * - le panneau des conditions de mesure est TOUJOURS présenté avec la vue ;
 * - `comparable: false` → AUCUNE conclusion : pas de badge d'écart, pas de valeurs
 *   chiffrées, seulement l'explication et les réserves du backend ;
 * - `comparable: true` → barres miroir (pattern F13) + badge d'écart G/D avec le
 *   pourcentage CALCULÉ CÔTÉ BACKEND (le frontend ne recalcule rien).
 */

import { http, HttpResponse } from 'msw'
import { screen, within } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { useSessionStore, type SessionUser } from '@/features/authentication/sessionStore'
import { TEST_API_ORIGIN } from '@/test/api-origin'
import { renderWithProviders } from '@/test/render'
import { server } from '@/test/server'
import { useActiveAthleteStore } from '@/stores/activeAthleteStore'

vi.stubEnv('VITE_API_BASE_URL', TEST_API_ORIGIN)

// Import dynamique APRÈS le stub : le client d’API résout l’origine au chargement du module.
const { BalanceChart } = await import('./BalanceChart')
const { balanceFixture } = await import('../fixtures')

const O = TEST_API_ORIGIN
const ATHLETE_ID = 'f1400000-aaaa-4aaa-8aaa-aaaaaaaaaaf2'

/** Utilisateur connecté (store de session en mémoire, pas de réseau d'auth). */
const USER: SessionUser = {
  id: '11111111-0000-4000-8000-000000000001',
  email: 'camille.dubois@example.com',
  first_name: 'Camille',
  last_name: 'Dubois',
  is_active: true,
  date_joined: '2026-01-01T00:00:00Z',
  email_verified_at: '2026-01-02T00:00:00Z',
  photo: null,
  locale: 'fr',
  timezone: 'Europe/Paris',
}

function paginated(results: object[]) {
  return { count: results.length, next: null, previous: null, results }
}

/** Catalogue musculaire (filtre « groupe ») : vide suffit à la carte. */
function catalogHandlers() {
  return [
    http.get(`${O}/api/v1/muscles/`, () => HttpResponse.json(paginated([]))),
    http.get(`${O}/api/v1/muscle-groups/`, () => HttpResponse.json(paginated([]))),
  ]
}

function renderChart(athleteId: string | null = ATHLETE_ID) {
  return renderWithProviders(
    [
      {
        path: '*',
        element: (
          <BalanceChart
            athleteId={athleteId}
            filters={{ metricId: 'rms', groupCode: null, from: null, to: null }}
            onFilterChange={() => undefined}
          />
        ),
      },
    ],
    { initialEntries: ['/app/comparisons?tab=balance'] },
  )
}

describe('BalanceChart (F14)', () => {
  beforeEach(() => {
    useSessionStore.setState({ accessToken: 'test-access-token', user: USER })
    useActiveAthleteStore.setState({ activeAthleteId: null })
  })

  it('comparable : barres miroir + badge d’écart G/D (pourcentage du backend)', async () => {
    server.use(
      http.get(`${O}/api/v1/athletes/:athletePk/balance/`, () =>
        HttpResponse.json(balanceFixture('comparable') as object),
      ),
      ...catalogHandlers(),
    )
    const { container } = renderChart()

    expect(
      await screen.findByRole('heading', { name: 'Équilibre gauche / droite' }),
    ).toBeInTheDocument()
    // Synthèse de période lue du backend (bornes + nombre de séances).
    expect(screen.getByText(/oct\. 2026 → .*nov\. 2026 · 5/)).toBeInTheDocument()

    // Conditions de mesure : les quatre sont réunies dans la fixture comparable.
    expect(screen.getByRole('heading', { name: 'Conditions de mesure' })).toBeInTheDocument()
    expect(screen.getAllByText('Réuni')).toHaveLength(4)

    // Écarts G/D : le pourcentage est calculé côté backend, affiché tel quel.
    expect(screen.getByText('Écart G/D 8 %')).toBeInTheDocument()
    expect(screen.getByText('Écart G/D 7,7 %')).toBeInTheDocument()

    // Barres miroir du premier muscle : côté droit = 100 % (référence), gauche < 100 %.
    const row = screen.getByTestId('balance-muscle-gluteus_maximus')
    expect(within(row).getByText('Grand fessier')).toBeInTheDocument()
    const leftBar = row.querySelector('[data-side="left"]') as HTMLElement
    const rightBar = row.querySelector('[data-side="right"]') as HTMLElement
    expect(rightBar.style.width).toBe('100%')
    expect(leftBar.style.width).not.toBe('100%')
    // Valeurs par côté (formatage fr, précision de l'indicateur RMS).
    expect(within(row).getByText('511')).toBeInTheDocument()
    expect(within(row).getByText('555,2')).toBeInTheDocument()

    expect(container.querySelector('[data-comparable="true"]')).not.toBeNull()
  })

  it('non comparable : AUCUNE conclusion — conditions visibles, réserves, pas de valeurs', async () => {
    server.use(
      http.get(`${O}/api/v1/athletes/:athletePk/balance/`, () =>
        HttpResponse.json(balanceFixture('not-comparable') as object),
      ),
      ...catalogHandlers(),
    )
    const { container } = renderChart()

    expect(
      await screen.findByRole('heading', { name: 'Pas de conclusion possible' }),
    ).toBeInTheDocument()
    expect(screen.getByText(/n’est pas concluant/)).toBeInTheDocument()

    // Le panneau des conditions reste présenté : 2 réunies (placement déclaré,
    // côtés mesurés), 2 manquantes (placement détaillé, calibration MVC).
    expect(screen.getByRole('heading', { name: 'Conditions de mesure' })).toBeInTheDocument()
    expect(screen.getAllByText('Réuni')).toHaveLength(2)
    expect(screen.getAllByText('Manquant')).toHaveLength(2)

    // Aucune conclusion chiffrée : ni badge d'écart, ni lignes de muscles.
    expect(screen.queryByText(/Écart G\/D/)).toBeNull()
    expect(container.querySelector('[data-testid^="balance-muscle-"]')).toBeNull()
    expect(screen.queryByText('555,2')).toBeNull()

    // Réserves du backend, localisées (codes stables).
    expect(screen.getByText(/Placement non détaillé/)).toBeInTheDocument()
    expect(screen.getByText(/Aucune calibration MVC applicable/)).toBeInTheDocument()

    expect(container.querySelector('[data-comparable="false"]')).not.toBeNull()
  })

  it('aucun muscle sur la période : état vide honnête', async () => {
    server.use(
      http.get(`${O}/api/v1/athletes/:athletePk/balance/`, () =>
        HttpResponse.json({
          metric: 'rms',
          group: null,
          period: { start: '2026-10-24', end: '2026-11-23' },
          session_count: 0,
          muscles: [],
          conditions: {
            setup_declared: false,
            setup_detailed: false,
            mvc_calibration_applicable: false,
            sides_covered: { left: false, right: false },
          },
          comparable: false,
          caveats: ['no_setup_declared'],
        }),
      ),
      ...catalogHandlers(),
    )
    renderChart()

    expect(await screen.findByText('Pas assez de données')).toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: 'Conditions de mesure' })).toBeNull()
  })

  it('échec de requête : état d’erreur + « Réessayer »', async () => {
    server.use(
      http.get(`${O}/api/v1/athletes/:athletePk/balance/`, () =>
        HttpResponse.json({ detail: 'Erreur interne.' }, { status: 500 }),
      ),
      ...catalogHandlers(),
    )
    renderChart()

    expect(await screen.findByRole('button', { name: 'Réessayer' })).toBeInTheDocument()
  })
})
