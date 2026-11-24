import { http, HttpResponse } from 'msw'
import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'

import { TEST_API_ORIGIN } from '@/test/api-origin'
import { renderWithProviders } from '@/test/render'
import { server } from '@/test/server'

vi.stubEnv('VITE_API_BASE_URL', TEST_API_ORIGIN)

// Import dynamique APRÈS le stub : le client d’API résout l’origine au chargement du module.
const { ReportsListPanel } = await import('./ReportsListPanel')

const O = TEST_API_ORIGIN
const ATHLETE_ID = 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee'
const SESSION_ID = 'c0000000-cccc-4ddd-8eee-ffffffffffff'
const REPORT_ID = 'd0000000-dddd-4eee-8fff-000000000001'
const LIST_URL = `${O}/api/v1/reports/`

/** Ligne de liste typée sur le schéma généré (formes `SessionReportListItem`). */
function listItem(overrides: Record<string, unknown> = {}) {
  return {
    id: REPORT_ID,
    session_id: SESSION_ID,
    session_started_at: '2026-11-24T10:00:00Z',
    athlete_name: 'Camille Test',
    format: 'json',
    status: 'completed',
    created_at: '2026-11-24T12:00:00Z',
    ...overrides,
  }
}

function renderList(initialEntry = '/app/reports') {
  return renderWithProviders(
    [{ path: '/app/reports', element: <ReportsListPanel athleteId={ATHLETE_ID} /> }],
    { initialEntries: [initialEntry] },
  )
}

/** Liens vers le détail des rapports (nom accessible = date affichée, convention F10). */
function detailLinks(): HTMLAnchorElement[] {
  return (screen.getAllByRole('link') as HTMLAnchorElement[]).filter((l) =>
    l.getAttribute('href')?.startsWith('/app/reports/'),
  )
}

describe('ReportsListPanel (F17)', () => {
  it('affiche les rapports : date, séance, format, état ; téléchargement si terminé', async () => {
    server.use(
      http.get(LIST_URL, () =>
        HttpResponse.json({
          count: 2,
          next: null,
          previous: null,
          results: [
            listItem(),
            listItem({
              id: 'd0000000-dddd-4eee-8fff-000000000002',
              format: 'csv',
              status: 'pending',
              created_at: '2026-11-23T09:00:00Z',
            }),
          ],
        }),
      ),
    )

    renderList()

    // Une ligne par rapport : lien vers le détail (date), lien séance, format.
    await waitFor(() => expect(detailLinks()).toHaveLength(2))
    expect(screen.getAllByRole('link', { name: 'Séance' })).toHaveLength(2)
    expect(screen.getByText('JSON')).toBeInTheDocument()
    expect(screen.getByText('CSV')).toBeInTheDocument()

    // États : terminé → pastille + bouton ; en attente → pastille, sans bouton.
    expect(screen.getByText('Terminé')).toBeInTheDocument()
    expect(screen.getByText('En attente')).toBeInTheDocument()
    const downloads = screen.getAllByRole('button', { name: 'Télécharger' })
    expect(downloads).toHaveLength(1)

    // Pagination : page unique → les deux boutons sont désactivés.
    expect(screen.getByRole('button', { name: 'Précédent' })).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Suivant' })).toBeDisabled()
  })

  it('état vide : aucun rapport, invitation à en générer un depuis une séance', async () => {
    server.use(
      http.get(LIST_URL, () =>
        HttpResponse.json({ count: 0, next: null, previous: null, results: [] }),
      ),
    )

    renderList()

    expect(await screen.findByText('Aucun rapport')).toBeInTheDocument()
    expect(screen.getByText('Générez un rapport depuis une séance terminée.')).toBeInTheDocument()
  })

  it('erreur : message + « Réessayer », puis la liste s’affiche au nouvel essai', async () => {
    const user = userEvent.setup()
    let attempts = 0
    server.use(
      http.get(LIST_URL, () => {
        attempts += 1
        if (attempts === 1) {
          return HttpResponse.json(
            { error: { code: 'internal_error', message: 'boom' } },
            { status: 500 },
          )
        }
        return HttpResponse.json({
          count: 1,
          next: null,
          previous: null,
          results: [listItem()],
        })
      }),
    )

    renderList()

    const retry = await screen.findByRole('button', { name: 'Réessayer' }, { timeout: 5000 })
    await user.click(retry)

    await waitFor(() => expect(detailLinks()).toHaveLength(1))
    expect(attempts).toBe(2)
  })

  it('la page est synchronisée avec l’URL (?page=2)', async () => {
    let seenPage: string | null = null
    server.use(
      http.get(LIST_URL, ({ request }) => {
        seenPage = new URL(request.url).searchParams.get('page')
        return HttpResponse.json({
          count: 3,
          next: `${LIST_URL}?page=2`,
          previous: `${LIST_URL}`,
          results: [listItem()],
        })
      }),
    )

    renderList('/app/reports?page=2')

    await waitFor(() => expect(detailLinks()).toHaveLength(1))
    expect(seenPage).toBe('2')
    expect(screen.getByText('Page 2')).toBeInTheDocument()

    // « Précédent » ramène à la page 1 (paramètre retiré de l’URL).
    const user = userEvent.setup()
    await user.click(screen.getByRole('button', { name: 'Précédent' }))
    await waitFor(() => expect(seenPage).toBe('1'))
    expect(screen.getByText('Page 1')).toBeInTheDocument()
  })
})
