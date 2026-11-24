import { http, HttpResponse } from 'msw'
import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { TEST_API_ORIGIN } from '@/test/api-origin'
import { renderWithProviders } from '@/test/render'
import { server } from '@/test/server'

vi.stubEnv('VITE_API_BASE_URL', TEST_API_ORIGIN)

// Import dynamique APRÈS le stub : le client d’API résout l’origine au chargement du module.
const { ReportDetailPanel } = await import('./ReportDetailPanel')

const O = TEST_API_ORIGIN
const SESSION_ID = 'c0000000-cccc-4ddd-8eee-ffffffffffff'
const REPORT_ID = 'd0000000-dddd-4eee-8fff-000000000001'
const DETAIL_URL = `${O}/api/v1/reports/${REPORT_ID}/`
const DOWNLOAD_URL = `${O}/api/v1/reports/${REPORT_ID}/download/`
const SESSION_URL = `${O}/api/v1/sessions/${SESSION_ID}/`

/** Séance minimale : le panneau n'affiche que son début (le schéma du rapport ne l'embarque pas). */
function sessionFixture() {
  return { id: SESSION_ID, started_at: '2026-11-24T12:00:00Z', ended_at: null }
}

/** Espions de téléchargement à restaurer après chaque test (un par rendu). */
const downloadSpies: Array<() => void> = []
afterEach(() => {
  for (const restore of downloadSpies.splice(0)) restore()
})

/** Espionne le déclenchement du téléchargement (même schéma qu’`AuthDownload.test`). */
function installDownloadSpy() {
  const anchors: HTMLAnchorElement[] = []
  const createObjectUrlSpy = vi.fn(() => 'blob:mock-report-detail')
  Object.defineProperty(URL, 'createObjectURL', { value: createObjectUrlSpy, configurable: true })
  Object.defineProperty(URL, 'revokeObjectURL', { value: vi.fn(), configurable: true })
  const originalCreateElement = document.createElement.bind(document)
  const createElementSpy = vi
    .spyOn(document, 'createElement')
    .mockImplementation((tagName: string) => {
      const element = originalCreateElement(tagName)
      if (tagName === 'a') anchors.push(element as HTMLAnchorElement)
      return element
    })
  const clickSpy = vi.spyOn(HTMLElement.prototype, 'click').mockImplementation(() => {})

  downloadSpies.push(() => {
    clickSpy.mockRestore()
    createElementSpy.mockRestore()
    delete (URL as unknown as Record<string, unknown>).createObjectURL
    delete (URL as unknown as Record<string, unknown>).revokeObjectURL
  })

  return { anchors }
}

function reportFixture(overrides: Record<string, unknown> = {}) {
  return {
    id: REPORT_ID,
    session_id: SESSION_ID,
    format: 'json',
    status: 'completed',
    download_url: null,
    error: null,
    created_at: '2026-11-24T12:00:00Z',
    started_at: '2026-11-24T12:00:01Z',
    finished_at: '2026-11-24T12:00:05Z',
    ...overrides,
  }
}

function renderDetail() {
  return renderWithProviders(
    [{ path: '/app/reports/:reportId', element: <ReportDetailPanel reportId={REPORT_ID} /> }],
    { initialEntries: [`/app/reports/${REPORT_ID}`] },
  )
}

describe('ReportDetailPanel (F17)', () => {
  it('404 : état lisible « rapport introuvable ou inaccessible », sans distinction', async () => {
    server.use(
      http.get(DETAIL_URL, () =>
        HttpResponse.json(
          { error: { code: 'not_found', message: 'Rapport introuvable.' } },
          { status: 404 },
        ),
      ),
    )

    renderDetail()

    expect(await screen.findByText('Rapport introuvable ou inaccessible')).toBeInTheDocument()
    expect(
      screen.getByText(
        'Ce rapport n’existe pas, vous n’y avez plus accès, ou sa génération a échoué.',
      ),
    ).toBeInTheDocument()
    // Le retour aux rapports est proposé.
    expect(screen.getByRole('link', { name: 'Retour aux rapports' })).toBeInTheDocument()
  })

  it('403 : même état lisible (le backend reste l’autorité sur les droits)', async () => {
    server.use(
      http.get(DETAIL_URL, () =>
        HttpResponse.json(
          { error: { code: 'forbidden', message: 'Accès refusé.' } },
          { status: 403 },
        ),
      ),
    )

    renderDetail()

    expect(await screen.findByText('Rapport introuvable ou inaccessible')).toBeInTheDocument()
  })

  it('rapport terminé : métadonnées + téléchargement authentifié', async () => {
    const user = userEvent.setup()
    const { anchors } = installDownloadSpy()
    server.use(
      http.get(DETAIL_URL, () => HttpResponse.json(reportFixture())),
      http.get(SESSION_URL, () => HttpResponse.json(sessionFixture())),
      http.get(
        DOWNLOAD_URL,
        () => new HttpResponse('{"ok":true}', { headers: { 'Content-Type': 'application/json' } }),
      ),
    )

    renderDetail()

    // Métadonnées : séance (lien affichant le début de la séance), format, dates.
    const sessionLink = await screen.findByRole('link', { name: /24 nov\. 2026/i })
    expect(sessionLink).toHaveAttribute('href', `/app/sessions/${SESSION_ID}`)
    expect(screen.getByText('JSON')).toBeInTheDocument()
    expect(screen.getByText('Terminé')).toBeInTheDocument()

    // Téléchargement : blob récupéré via l’API authentifiée, jamais de lien direct.
    // On filtre sur l’attribut `download` : les liens du panneau n’en ont pas.
    const downloaded = () => anchors.filter((a) => a.download !== '')
    await user.click(screen.getByRole('button', { name: 'Télécharger le rapport' }))
    await waitFor(() => expect(downloaded()).toHaveLength(1), { timeout: 5000 })
    expect(downloaded()[0].href).toBe('blob:mock-report-detail')
  })

  it('génération en cours : statut suivi, pas encore de téléchargement', async () => {
    server.use(
      http.get(DETAIL_URL, () =>
        HttpResponse.json(reportFixture({ status: 'processing', finished_at: null })),
      ),
      http.get(SESSION_URL, () => HttpResponse.json(sessionFixture())),
    )

    renderDetail()

    expect(await screen.findByText('Génération en cours')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Télécharger le rapport' })).not.toBeInTheDocument()
  })

  it('génération échouée : erreur du backend affichée, sans téléchargement', async () => {
    server.use(
      http.get(DETAIL_URL, () =>
        HttpResponse.json(
          reportFixture({ status: 'failed', error: 'Le moteur PDF est indisponible.' }),
        ),
      ),
      http.get(SESSION_URL, () => HttpResponse.json(sessionFixture())),
    )

    renderDetail()

    expect(await screen.findByText('La génération a échoué')).toBeInTheDocument()
    expect(screen.getByText('Le moteur PDF est indisponible.')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Télécharger le rapport' })).not.toBeInTheDocument()
  })
})
