import { http, HttpResponse } from 'msw'
import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { TEST_API_ORIGIN } from '@/test/api-origin'
import { renderWithProviders } from '@/test/render'
import { server } from '@/test/server'

vi.stubEnv('VITE_API_BASE_URL', TEST_API_ORIGIN)

// Import dynamique APRÈS le stub : le client d’API résout l’origine au chargement du module.
const { AuthDownload } = await import('./AuthDownload')

/** Espions de téléchargement à restaurer après chaque test (un par rendu). */
const downloadSpies: Array<() => void> = []
afterEach(() => {
  for (const restore of downloadSpies.splice(0)) restore()
})

const O = TEST_API_ORIGIN
/** Route relative telle que fournie par `error_report_url` du backend. */
const REPORT_ROUTE = '/api/v1/imports/b0000000-aaaa-4bbb-8ccc-d00000000001/errors/'
const REPORT_URL = `${O}${REPORT_ROUTE}`

const CSV_BODY = 'ligne;motif\n2;valeur invalide\n'

/**
 * Lit un Blob en texte : le blob provient d'undici (MSW/Node) et porte `.text()` ;
 * repli `FileReader` pour les blobs jsdom natifs.
 */
async function readBlob(blob: Blob): Promise<string> {
  const withText = blob as Blob & { text?: () => Promise<string> }
  if (typeof withText.text === 'function') return withText.text()
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result))
    reader.onerror = () => reject(reader.error)
    reader.readAsText(blob)
  })
}

/** Espionne le déclenchement du téléchargement (même schéma que `MetricsTable`). */
function installDownloadSpy() {
  const anchors: HTMLAnchorElement[] = []
  const blobs: Blob[] = []
  const createObjectUrlSpy = vi.fn((blob: Blob) => {
    blobs.push(blob)
    return 'blob:mock-auth-download'
  })
  const revokeObjectUrlSpy = vi.fn()
  Object.defineProperty(URL, 'createObjectURL', { value: createObjectUrlSpy, configurable: true })
  Object.defineProperty(URL, 'revokeObjectURL', { value: revokeObjectUrlSpy, configurable: true })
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

  return { anchors, blobs }
}

function renderButton(props: { filename?: string; labelKey?: string } = {}) {
  const utils = installDownloadSpy()
  renderWithProviders([
    {
      path: '/',
      element: (
        <AuthDownload
          url={REPORT_ROUTE}
          filename={props.filename}
          labelKey={props.labelKey ?? 'authDownload.defaultLabel'}
        />
      ),
    },
  ])
  return utils
}

describe('AuthDownload (F17)', () => {
  it('télécharge le blob avec le nom de Content-Disposition', async () => {
    const user = userEvent.setup()
    const { anchors, blobs } = renderButton()
    server.use(
      http.get(
        REPORT_URL,
        () =>
          new HttpResponse(CSV_BODY, {
            headers: {
              'Content-Type': 'text/csv; charset=utf-8',
              'Content-Disposition': 'attachment; filename="rapport-erreurs.csv"',
            },
          }),
      ),
    )

    await user.click(screen.getByRole('button', { name: 'Télécharger' }))

    await waitFor(() => expect(anchors).toHaveLength(1), { timeout: 5000 })
    expect(anchors[0].download).toBe('rapport-erreurs.csv')
    expect(anchors[0].href).toBe('blob:mock-auth-download')
    expect(blobs).toHaveLength(1)
    expect(await readBlob(blobs[0])).toBe(CSV_BODY)
  })

  it('décode un Content-Disposition UTF-8 (filename*)', async () => {
    const user = userEvent.setup()
    const { anchors } = renderButton()
    server.use(
      http.get(
        REPORT_URL,
        () =>
          new HttpResponse(CSV_BODY, {
            headers: {
              'Content-Type': 'text/csv; charset=utf-8',
              'Content-Disposition': "attachment; filename*=UTF-8''rapport%20d%C3%A9mo.csv",
            },
          }),
      ),
    )

    await user.click(screen.getByRole('button', { name: 'Télécharger' }))

    await waitFor(() => expect(anchors).toHaveLength(1), { timeout: 5000 })
    expect(anchors[0].download).toBe('rapport démo.csv')
  })

  it('tombe sur la prop `filename` sans Content-Disposition', async () => {
    const user = userEvent.setup()
    const { anchors } = renderButton({ filename: 'repli.csv' })
    server.use(
      http.get(
        REPORT_URL,
        () => new HttpResponse(CSV_BODY, { headers: { 'Content-Type': 'text/csv' } }),
      ),
    )

    await user.click(screen.getByRole('button', { name: 'Télécharger' }))

    await waitFor(() => expect(anchors).toHaveLength(1), { timeout: 5000 })
    expect(anchors[0].download).toBe('repli.csv')
  })

  it('échec HTTP : message d’erreur + « Réessayer », puis succès au nouvel essai', async () => {
    const user = userEvent.setup()
    const { anchors } = renderButton({ filename: 'rapport.csv' })
    let attempts = 0
    server.use(
      http.get(REPORT_URL, () => {
        attempts += 1
        if (attempts === 1) {
          return HttpResponse.json(
            { error: { code: 'internal_error', message: 'boom' } },
            { status: 500 },
          )
        }
        return new HttpResponse(CSV_BODY, { headers: { 'Content-Type': 'text/csv' } })
      }),
    )

    await user.click(screen.getByRole('button', { name: 'Télécharger' }))
    expect(
      await screen.findByText('Le téléchargement a échoué.', undefined, { timeout: 5000 }),
    ).toBeInTheDocument()
    expect(attempts).toBe(1)

    // L’essai reprend le même bouton d’erreur.
    await user.click(screen.getByRole('button', { name: 'Réessayer' }))
    await waitFor(() => expect(anchors).toHaveLength(1), { timeout: 5000 })
    expect(anchors[0].download).toBe('rapport.csv')
    expect(attempts).toBe(2)
  })

  it('échec réseau : message dédié (jamais brut)', async () => {
    const user = userEvent.setup()
    renderButton()
    server.use(http.get(REPORT_URL, () => HttpResponse.error()))

    await user.click(screen.getByRole('button', { name: 'Télécharger' }))
    expect(
      await screen.findByText('Impossible de joindre le serveur.', undefined, { timeout: 5000 }),
    ).toBeInTheDocument()
    // Le bouton de nouvel essai est proposé.
    expect(screen.getByRole('button', { name: 'Réessayer' })).toBeInTheDocument()
  })
})
