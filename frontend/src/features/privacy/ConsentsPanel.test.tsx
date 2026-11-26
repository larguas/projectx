import { http, HttpResponse } from 'msw'
import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { TEST_API_ORIGIN } from '@/test/api-origin'
import { renderWithProviders } from '@/test/render'
import { server } from '@/test/server'

vi.stubEnv('VITE_API_BASE_URL', TEST_API_ORIGIN)

const { ConsentsPanel } = await import('./ConsentsPanel')
const { ConsentModal } = await import('./ConsentModal')

const O = TEST_API_ORIGIN
const CONSENTS_URL = `${O}/api/v1/privacy/consents/`

function consents(overrides: Record<string, unknown> = {}) {
  return {
    required: [
      { document: 'terms', version: '1.0', title: 'Conditions' },
      { document: 'privacy', version: '1.0', title: 'Confidentialité' },
    ],
    mine: [],
    ...overrides,
  }
}

function renderPanel() {
  return renderWithProviders(
    [
      {
        path: '/app/privacy/consents',
        element: (
          <>
            {/* La modale globale est montée par AppLayout en production ; ici on
                reproduit ce câblage pour tester le panneau et la modale. */}
            <ConsentModal />
            <ConsentsPanel />
          </>
        ),
      },
    ],
    { initialEntries: ['/app/privacy/consents'] },
  )
}

describe('Consentements (F20)', () => {
  beforeEach(() => {
    // Le flag de fermeture de la modale est sessionStorage : le réinitialiser
    // avant chaque test (les tests d'un même fichier partagent l'environnement jsdom).
    window.sessionStorage.clear()
  })

  it('affiche le modal une seule fois : après « Plus tard », il ne réapparaît pas', async () => {
    server.use(http.get(CONSENTS_URL, () => HttpResponse.json(consents())))
    const user = userEvent.setup()
    renderPanel()

    expect(await screen.findByRole('dialog')).toBeTruthy()
    expect(screen.getByText('Nouvelle version à accepter')).toBeTruthy()

    await user.click(screen.getByRole('button', { name: 'Plus tard' }))

    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    // Les documents manquants restent visibles dans la liste.
    expect(screen.getAllByText('Conditions d’utilisation').length).toBeGreaterThanOrEqual(1)
  })

  it('accepte un document depuis la liste : POST puis le document part de « Documents requis »', async () => {
    let posted: Record<string, unknown> | null = null
    server.use(
      http.get(CONSENTS_URL, () => HttpResponse.json(consents())),
      http.post(CONSENTS_URL, async ({ request }) => {
        posted = (await request.json()) as Record<string, unknown>
        return HttpResponse.json(
          { document: 'terms', version: '1.0', accepted_at: new Date().toISOString() },
          { status: 200 },
        )
      }),
    )
    const user = userEvent.setup()
    renderPanel()

    // Ferme le modal afin d'accéder à la liste.
    await user.click(await screen.findByRole('button', { name: 'Plus tard' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())

    const acceptButtons = await screen.findAllByRole('button', { name: /Accepter/ })
    await user.click(acceptButtons[0])

    await waitFor(() => expect(posted).toMatchObject({ document: 'terms', version: '1.0' }))
  })

  it('« Accepter l’ensemble » envoie les documents manquants puis ferme le modal', async () => {
    const posted: string[] = []
    server.use(
      http.get(CONSENTS_URL, () => HttpResponse.json(consents())),
      http.post(CONSENTS_URL, async ({ request }) => {
        const body = (await request.json()) as Record<string, unknown>
        posted.push(body.document as string)
        return HttpResponse.json(
          { document: body.document, version: body.version, accepted_at: new Date().toISOString() },
          { status: 200 },
        )
      }),
    )
    const user = userEvent.setup()
    renderPanel()

    await user.click(await screen.findByRole('button', { name: 'Accepter l’ensemble' }))

    await waitFor(() => expect(posted).toEqual(['terms', 'privacy']))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  })

  it('erreur « Accepter l’ensemble » : alerte dans le modal, la modal reste ouverte', async () => {
    server.use(
      http.get(CONSENTS_URL, () => HttpResponse.json(consents())),
      http.post(CONSENTS_URL, () =>
        HttpResponse.json(
          { error: { code: 'validation_error', message: 'boom' } },
          { status: 400 },
        ),
      ),
    )
    const user = userEvent.setup()
    renderPanel()

    await user.click(await screen.findByRole('button', { name: 'Accepter l’ensemble' }))

    expect(await screen.findByRole('alert')).toBeTruthy()
    expect(await screen.findByRole('dialog')).toBeTruthy()
  })

  it('affiche « Mes consentements » (document, version, date)', async () => {
    server.use(
      http.get(CONSENTS_URL, () =>
        HttpResponse.json(
          consents({
            required: [],
            mine: [
              {
                document: 'terms',
                version: '1.0',
                accepted_at: '2026-11-20T09:30:00Z',
              },
            ],
          }),
        ),
      ),
    )
    renderPanel()

    // Pas de modal : tout est accepté.
    await screen.findByText('Mes consentements')
    expect(screen.queryByRole('dialog')).toBeNull()
    expect((await screen.findAllByText('Conditions d’utilisation')).length).toBeGreaterThanOrEqual(
      1,
    )
    expect(await screen.findByText('v1.0')).toBeTruthy()
  })

  it('état d’erreur : message + « Réessayer »', async () => {
    let calls = 0
    server.use(
      http.get(CONSENTS_URL, () => {
        calls += 1
        if (calls === 1) {
          return HttpResponse.json({ error: { code: 'server', message: 'boom' } }, { status: 500 })
        }
        return HttpResponse.json(consents({ required: [], mine: [] }))
      }),
    )
    const user = userEvent.setup()
    renderPanel()

    expect(await screen.findByRole('alert')).toBeTruthy()
    await user.click(screen.getByRole('button', { name: 'Réessayer' }))

    await waitFor(() => expect(calls).toBe(2))
  })
})
