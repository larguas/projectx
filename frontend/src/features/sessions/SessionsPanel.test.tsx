import { http, HttpResponse } from 'msw'
import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'

import { TEST_API_ORIGIN } from '@/test/api-origin'
import { renderWithProviders } from '@/test/render'
import { server } from '@/test/server'

vi.stubEnv('VITE_API_BASE_URL', TEST_API_ORIGIN)

// Import dynamique APRÈS le stub : le client d’API résout l’origine au chargement du module.
const { SessionsPanel } = await import('./SessionsPanel')

const O = TEST_API_ORIGIN
const SESSION_ID = 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee'
const ATHLETE_ID = '11111111-2222-4333-8444-555555555555'
const EXERCISE_ID = '98765432-1abc-4def-8012-3456789abcdef0'
const DEVICE_ID = 'b4c256b0-3319-4f8c-88f8-e2f2c5db1ada'

const SESSION_WITH_SETUP = {
  id: SESSION_ID,
  athlete: { id: ATHLETE_ID, sport: 'Rugby' },
  session_type: 'training',
  setup: { id: 'setup-1', name: 'Placement biceps', version: 2 },
  setup_declared: true,
  exercise: { id: EXERCISE_ID, name: 'Curl biceps', movement_type: 'isolation' },
  workout: null,
  status: 'completed',
  source: 'mobile',
  protocol_version: 1,
  started_at: '2026-11-17T08:00:00Z',
  ended_at: '2026-11-17T08:42:00Z',
  calibration_type: null,
  created_at: '2026-11-17T07:55:00Z',
  warnings: [],
}

const SESSION_WITHOUT_SETUP = {
  ...SESSION_WITH_SETUP,
  id: 'bbbbbbbb-cccc-4ddd-8eee-ffffffffffff',
  setup: null,
  setup_declared: false,
  exercise: null,
  workout: null,
  status: 'created',
  started_at: null,
  ended_at: null,
  warnings: ['setup_not_declared'],
}

function paginated(results: object[], extra: Record<string, unknown> = {}) {
  return { count: results.length, next: null, previous: null, results, ...extra }
}

/** Les filtres chargent aussi leurs options (sportifs, exercices, capteurs). */
function optionHandlers() {
  return [
    http.get(`${O}/api/v1/athletes/`, () =>
      HttpResponse.json(paginated([{ id: ATHLETE_ID, sport: 'Rugby' }])),
    ),
    http.get(`${O}/api/v1/exercises/`, () =>
      HttpResponse.json(
        paginated([{ id: EXERCISE_ID, name: 'Curl biceps', movement_type: 'isolation' }]),
      ),
    ),
    http.get(`${O}/api/v1/devices/`, () =>
      HttpResponse.json(
        paginated([{ id: DEVICE_ID, name: 'Capteur démo', serial_number: 'EMG-DEMO-0001' }]),
      ),
    ),
  ]
}

function renderPanel(initialEntry = '/app/sessions') {
  return renderWithProviders([{ path: '*', element: <SessionsPanel /> }], {
    initialEntries: [initialEntry],
  })
}

describe('SessionsPanel (F10)', () => {
  it('affiche la liste : lien vers le détail, sportif, type, statut, durée, placement', async () => {
    server.use(
      http.get(`${O}/api/v1/sessions/`, () => HttpResponse.json(paginated([SESSION_WITH_SETUP]))),
      ...optionHandlers(),
    )
    renderPanel()

    const link = await screen.findByRole('link', { name: /17 nov\. 2026/i })
    expect(link).toHaveAttribute('href', `/app/sessions/${SESSION_ID}`)
    expect(screen.getByText('Rugby')).toBeInTheDocument()
    expect(screen.getByText('Entraînement')).toBeInTheDocument()
    expect(screen.getByText('Terminée')).toBeInTheDocument()
    expect(screen.getByText('42 min')).toBeInTheDocument()
    expect(screen.getByText(/Placement biceps · v2/)).toBeInTheDocument()
  })

  it('séance sans placement : badge « Non déclaré » et durée absente', async () => {
    server.use(
      http.get(`${O}/api/v1/sessions/`, () =>
        HttpResponse.json(paginated([SESSION_WITHOUT_SETUP])),
      ),
      ...optionHandlers(),
    )
    renderPanel()

    await screen.findByRole('link')
    expect(screen.getByText('Non déclaré')).toBeInTheDocument()
    expect(screen.getAllByText('—').length).toBeGreaterThan(0)
  })

  it('aucune séance : état vide avec message capteur', async () => {
    server.use(
      http.get(`${O}/api/v1/sessions/`, () => HttpResponse.json(paginated([]))),
      ...optionHandlers(),
    )
    renderPanel()

    expect(await screen.findByText('Aucune séance')).toBeInTheDocument()
    expect(screen.getByText(/Connectez votre capteur via le module PC/)).toBeInTheDocument()
  })

  it('aucun résultat avec filtres : état vide dédié + réinitialisation', async () => {
    const seenStatuses: (string | null)[] = []
    server.use(
      http.get(`${O}/api/v1/sessions/`, ({ request }) => {
        const url = new URL(request.url)
        seenStatuses.push(url.searchParams.get('status'))
        return HttpResponse.json(paginated([]))
      }),
      ...optionHandlers(),
    )
    renderPanel('/app/sessions?status=completed')

    expect(await screen.findByText('Aucune séance ne correspond aux filtres')).toBeInTheDocument()
    const user = userEvent.setup()
    await user.click(screen.getByRole('button', { name: 'Effacer les filtres' }))

    // L'URL est vidée et la liste rechargée sans filtre.
    await waitFor(() => expect(seenStatuses).toEqual(['completed', null]))
  })

  it('erreur de chargement : message + « Réessayer » relance la requête', async () => {
    let calls = 0
    server.use(
      http.get(`${O}/api/v1/sessions/`, () => {
        calls += 1
        if (calls === 1) {
          return HttpResponse.json(
            { error: { code: 'unknown_error', message: 'Erreur.' } },
            { status: 500 },
          )
        }
        return HttpResponse.json(paginated([SESSION_WITH_SETUP]))
      }),
      ...optionHandlers(),
    )
    renderPanel()

    expect(await screen.findByRole('alert')).toBeInTheDocument()
    const user = userEvent.setup()
    await user.click(screen.getByRole('button', { name: 'Réessayer' }))
    expect(await screen.findByText(/Placement biceps · v2/)).toBeInTheDocument()
  })

  it('filtre statut : sélection met à jour l’URL et la requête backend', async () => {
    const seenStatuses: (string | null)[] = []
    server.use(
      http.get(`${O}/api/v1/sessions/`, ({ request }) => {
        const url = new URL(request.url)
        seenStatuses.push(url.searchParams.get('status'))
        return HttpResponse.json(paginated([SESSION_WITH_SETUP]))
      }),
      ...optionHandlers(),
    )
    renderPanel()
    await screen.findByRole('link')

    const user = userEvent.setup()
    await user.click(screen.getByLabelText('Statut'))
    await user.click(await screen.findByRole('option', { name: 'Enregistrement' }))

    // Première requête sans filtre, puis `status=recording`.
    await waitFor(() => expect(seenStatuses).toEqual([null, 'recording']))
  })

  it('filtre « placement non déclaré » : case à cocher → `setup_declared=false`', async () => {
    const seenParams: (string | null)[] = []
    server.use(
      http.get(`${O}/api/v1/sessions/`, ({ request }) => {
        const url = new URL(request.url)
        seenParams.push(url.searchParams.get('setup_declared'))
        return HttpResponse.json(paginated([SESSION_WITHOUT_SETUP]))
      }),
      ...optionHandlers(),
    )
    renderPanel()
    await screen.findByRole('link')

    const user = userEvent.setup()
    await user.click(screen.getByLabelText('Placement non déclaré'))

    // Première requête sans filtre, puis `setup_declared=false`.
    await waitFor(() => expect(seenParams).toEqual([null, 'false']))
  })

  it('pagination : « Suivant » passe à la page 2 (paramètre `page`)', async () => {
    const seenPages: string[] = []
    server.use(
      http.get(`${O}/api/v1/sessions/`, ({ request }) => {
        const url = new URL(request.url)
        seenPages.push(url.searchParams.get('page') ?? '1')
        return HttpResponse.json(
          paginated([SESSION_WITH_SETUP], { next: `${O}/api/v1/sessions/?page=2&offset=0` }),
        )
      }),
      ...optionHandlers(),
    )
    renderPanel()
    await screen.findByRole('link')

    const user = userEvent.setup()
    await user.click(screen.getByRole('button', { name: 'Suivant' }))

    await waitFor(() => expect(seenPages).toEqual(['1', '2']))
    expect(screen.getByText('Page 2')).toBeInTheDocument()
  })

  it('tri : « Trier par » + « Ordre » mettent à jour l’URL et la requête backend', async () => {
    const seen: Array<{ sortBy: string | null; order: string | null }> = []
    server.use(
      http.get(`${O}/api/v1/sessions/`, ({ request }) => {
        const url = new URL(request.url)
        seen.push({
          sortBy: url.searchParams.get('sort_by'),
          order: url.searchParams.get('order'),
        })
        return HttpResponse.json(paginated([SESSION_WITH_SETUP]))
      }),
      ...optionHandlers(),
    )
    renderPanel()
    await screen.findByRole('link')

    const user = userEvent.setup()
    await user.click(screen.getByLabelText('Trier par'))
    await user.click(await screen.findByRole('option', { name: 'Date de création' }))
    await user.click(screen.getByLabelText('Ordre'))
    await user.click(await screen.findByRole('option', { name: 'Décroissant' }))

    // Première requête sans tri, puis `sort_by`, puis `sort_by` + `order`.
    await waitFor(() =>
      expect(seen).toEqual([
        { sortBy: null, order: null },
        { sortBy: 'created_at', order: null },
        { sortBy: 'created_at', order: 'desc' },
      ]),
    )
  })

  it('tri : option « Par défaut » retire `sort` et `order` de l’URL', async () => {
    const seen: Array<{ sortBy: string | null; order: string | null }> = []
    server.use(
      http.get(`${O}/api/v1/sessions/`, ({ request }) => {
        const url = new URL(request.url)
        seen.push({
          sortBy: url.searchParams.get('sort_by'),
          order: url.searchParams.get('order'),
        })
        return HttpResponse.json(paginated([SESSION_WITH_SETUP]))
      }),
      ...optionHandlers(),
    )
    renderPanel('/app/sessions?sort=started_at&order=asc')
    await screen.findByRole('link')

    const user = userEvent.setup()
    await user.click(screen.getByLabelText('Trier par'))
    await user.click(await screen.findByRole('option', { name: 'Par défaut' }))

    // L’URL perd les deux paramètres et la liste rechargée sans tri.
    await waitFor(() =>
      expect(seen).toEqual([
        { sortBy: 'started_at', order: 'asc' },
        { sortBy: null, order: null },
      ]),
    )
  })

  it('tri refusé par le backend (400 `invalid_sort`) : retrait silencieux, liste sans tri', async () => {
    const seen: Array<{ sortBy: string | null; order: string | null }> = []
    server.use(
      http.get(`${O}/api/v1/sessions/`, ({ request }) => {
        const url = new URL(request.url)
        seen.push({
          sortBy: url.searchParams.get('sort_by'),
          order: url.searchParams.get('order'),
        })
        if (url.searchParams.has('sort_by')) {
          return HttpResponse.json(
            { error: { code: 'invalid_sort', message: 'Champ de tri inconnu.' } },
            { status: 400 },
          )
        }
        return HttpResponse.json(paginated([SESSION_WITH_SETUP]))
      }),
      ...optionHandlers(),
    )
    renderPanel('/app/sessions?sort=created_at&order=desc')

    // La liste s’affiche sans tri, sans état d’erreur visible.
    const link = await screen.findByRole('link', { name: /17 nov\. 2026/i })
    expect(link).toHaveAttribute('href', `/app/sessions/${SESSION_ID}`)
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()

    // La requête triée refusée est remplacée par une requête sans tri.
    await waitFor(() =>
      expect(seen).toEqual([
        { sortBy: 'created_at', order: 'desc' },
        { sortBy: null, order: null },
      ]),
    )
  })
})
