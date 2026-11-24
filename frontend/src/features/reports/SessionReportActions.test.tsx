import { http, HttpResponse } from 'msw'
import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { TEST_API_ORIGIN } from '@/test/api-origin'
import { renderWithProviders } from '@/test/render'
import { server } from '@/test/server'

vi.stubEnv('VITE_API_BASE_URL', TEST_API_ORIGIN)

// Import dynamique APRÈS le stub : le client d’API résout l’origine au chargement du module.
const { SessionReportActions } = await import('./SessionReportActions')

const O = TEST_API_ORIGIN
const SESSION_ID = 'c0000000-cccc-4ddd-8eee-ffffffffffff'
const REPORT_ID = 'd0000000-dddd-4eee-8fff-000000000001'
const CREATE_URL = `${O}/api/v1/sessions/${SESSION_ID}/reports/`
const DETAIL_URL = `${O}/api/v1/reports/${REPORT_ID}/`
const METRICS_URL = `${O}/api/v1/sessions/${SESSION_ID}/exports/metrics.csv/`
const SIGNALS_URL = `${O}/api/v1/sessions/${SESSION_ID}/exports/signals.csv/`

/** Espions de téléchargement à restaurer après chaque test (un par rendu). */
const downloadSpies: Array<() => void> = []
afterEach(() => {
  for (const restore of downloadSpies.splice(0)) restore()
})

/** Espionne le déclenchement du téléchargement (même schéma qu’`AuthDownload.test`). */
function installDownloadSpy() {
  const anchors: HTMLAnchorElement[] = []
  Object.defineProperty(URL, 'createObjectURL', {
    value: vi.fn(() => 'blob:mock-session-reports'),
    configurable: true,
  })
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

function renderActions() {
  return renderWithProviders(
    [{ path: '/app/sessions/:id', element: <SessionReportActions sessionId={SESSION_ID} /> }],
    { initialEntries: [`/app/sessions/${SESSION_ID}`] },
  )
}

describe('SessionReportActions (F17)', () => {
  it('propose la génération JSON/CSV/PDF et les exports indicateurs/signaux', async () => {
    renderActions()

    expect(await screen.findByRole('button', { name: 'JSON' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'CSV' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'PDF' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Indicateurs (CSV)' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Signaux (CSV)' })).toBeInTheDocument()

    // Rappel : l’en-tête du CSV porte la version de l’algorithme et les paramètres.
    expect(
      screen.getByText(
        'L’en-tête du fichier indique la version de l’algorithme et les paramètres utilisés.',
      ),
    ).toBeInTheDocument()

    // Avant toute génération : pas encore de suivi ni de téléchargement.
    expect(screen.queryByRole('button', { name: 'Télécharger le rapport' })).not.toBeInTheDocument()
  })

  it('génération → suivi du rapport → téléchargement une fois terminé', async () => {
    const user = userEvent.setup()
    const { anchors } = installDownloadSpy()
    let postBody: unknown
    server.use(
      http.post(CREATE_URL, async ({ request }) => {
        postBody = await request.json()
        return HttpResponse.json({ id: REPORT_ID, status: 'pending' }, { status: 201 })
      }),
      http.get(DETAIL_URL, () =>
        HttpResponse.json({
          id: REPORT_ID,
          session_id: SESSION_ID,
          format: 'json',
          status: 'completed',
          download_url: null,
          error: null,
          created_at: '2026-11-24T12:00:00Z',
          started_at: '2026-11-24T12:00:01Z',
          finished_at: '2026-11-24T12:00:05Z',
        }),
      ),
      http.get(
        `${O}/api/v1/reports/${REPORT_ID}/download/`,
        () => new HttpResponse('{"ok":true}', { headers: { 'Content-Type': 'application/json' } }),
      ),
    )

    renderActions()

    await user.click(await screen.findByRole('button', { name: 'JSON' }))
    expect(postBody).toEqual({ format: 'json' })

    // Le suivi apparaît, puis le rapport terminé expose son téléchargement.
    expect(await screen.findByText('Suivi du rapport')).toBeInTheDocument()
    const download = await screen.findByRole('button', { name: 'Télécharger le rapport' })
    expect(screen.getByText('Terminé')).toBeInTheDocument()

    await user.click(download)
    await waitFor(() => expect(anchors).toHaveLength(1), { timeout: 5000 })
  })

  it('400 no_analysis : message dédié « séance sans analyse »', async () => {
    const user = userEvent.setup()
    server.use(
      http.post(CREATE_URL, () =>
        HttpResponse.json(
          { error: { code: 'no_analysis', message: 'Aucun run d’analyse abouti.' } },
          { status: 400 },
        ),
      ),
    )

    renderActions()

    await user.click(await screen.findByRole('button', { name: 'PDF' }))

    expect(
      await screen.findByText(
        'Cette séance n’a pas d’analyse aboutie : impossible de générer un rapport.',
      ),
    ).toBeInTheDocument()
  })

  it('exports CSV : indicateurs et signaux téléchargés via l’API authentifiée', async () => {
    const user = userEvent.setup()
    const { anchors } = installDownloadSpy()
    let metricsCalls = 0
    let signalsCalls = 0
    server.use(
      http.get(METRICS_URL, () => {
        metricsCalls += 1
        return new HttpResponse('metric;value\n', {
          headers: { 'Content-Type': 'text/csv; charset=utf-8' },
        })
      }),
      http.get(SIGNALS_URL, () => {
        signalsCalls += 1
        return new HttpResponse('timestamp;channel;value\n', {
          headers: { 'Content-Type': 'text/csv; charset=utf-8' },
        })
      }),
    )

    renderActions()

    await user.click(await screen.findByRole('button', { name: 'Indicateurs (CSV)' }))
    await waitFor(() => expect(metricsCalls).toBe(1), { timeout: 5000 })

    await user.click(screen.getByRole('button', { name: 'Signaux (CSV)' }))
    await waitFor(() => expect(signalsCalls).toBe(1), { timeout: 5000 })

    // Noms de fichier par défaut : dernier segment de la route.
    const downloaded = anchors.filter((a) => a.download !== '')
    expect(downloaded).toHaveLength(2)
    expect(downloaded.map((a) => a.download)).toEqual(['metrics.csv', 'signals.csv'])
  })
})
