import { http, HttpResponse } from 'msw'
import { screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { TEST_API_ORIGIN } from '@/test/api-origin'
import { renderWithProviders } from '@/test/render'
import { server } from '@/test/server'

vi.stubEnv('VITE_API_BASE_URL', TEST_API_ORIGIN)

const { ClientsList } = await import('@/features/account-settings/ClientsList')

const O = TEST_API_ORIGIN

/**
 * jsdom n'expose pas matchMedia : sans stub, `useMediaQuery` retombe sur la
 * mise en page desktop. Avec `matches: false`, on simule un écran < 640 px.
 */
function installMatchMedia(matches: boolean) {
  vi.stubGlobal(
    'matchMedia',
    vi.fn().mockReturnValue({
      matches,
      media: '',
      onchange: null,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      dispatchEvent: () => false,
    }),
  )
}

afterEach(() => {
  vi.unstubAllGlobals()
})

const CLIENT = {
  id: '44444444-4444-4444-8444-444444444444',
  client_type: 'pc_agent',
  client_name: 'Emg PC — Bureau',
  client_version: '1.2.0',
  status: 'approved',
  created_at: '2026-11-01T00:00:00Z',
  expires_at: '2026-12-01T00:00:00Z',
  last_polled_at: '2026-11-15T08:30:00Z',
}

function renderList() {
  return renderWithProviders([{ path: '/app/settings/clients', element: <ClientsList /> }], {
    initialEntries: ['/app/settings/clients'],
  })
}

describe('applications connectées (F06)', () => {
  it('liste les clients autorisés (nom, type, version)', async () => {
    server.use(
      http.get(`${O}/api/v1/auth/clients/`, () =>
        HttpResponse.json({ count: 1, next: null, previous: null, results: [CLIENT] }),
      ),
    )
    renderList()

    expect(await screen.findByText('Emg PC — Bureau')).toBeTruthy()
    expect(screen.getByText('Module PC')).toBeTruthy()
    expect(screen.getByText('1.2.0')).toBeTruthy()
  })

  it('sous le breakpoint sm, affiche une liste empilée dont « Révoquer » ouvre la confirmation', async () => {
    installMatchMedia(false)
    server.use(
      http.get(`${O}/api/v1/auth/clients/`, () =>
        HttpResponse.json({ count: 1, next: null, previous: null, results: [CLIENT] }),
      ),
    )
    const user = userEvent.setup()
    renderList()

    // Un seul bouton « Révoquer » : le tableau n'est pas rendu en double.
    await screen.findByRole('button', { name: 'Révoquer' })
    expect(screen.getByText('Emg PC — Bureau')).toBeTruthy()
    expect(screen.getByText('Module PC')).toBeTruthy()
    expect(screen.getByText('1.2.0')).toBeTruthy()

    // La confirmation s'ouvre depuis la carte mobile.
    await user.click(screen.getByRole('button', { name: 'Révoquer' }))
    const dialog = await screen.findByRole('dialog')
    expect(within(dialog).getByText(/« Emg PC — Bureau » ne pourra plus accéder/)).toBeTruthy()
  })

  it('affiche l’état vide quand aucun client n’est autorisé', async () => {
    server.use(
      http.get(`${O}/api/v1/auth/clients/`, () =>
        HttpResponse.json({ count: 0, next: null, previous: null, results: [] }),
      ),
    )
    renderList()

    expect(await screen.findByText('Aucune application connectée')).toBeTruthy()
    expect(
      screen.getByText(
        'Le module PC et les applications mobiles apparaîtront ici après leur première connexion.',
      ),
    ).toBeTruthy()
  })

  it('affiche l’état d’erreur avec « Réessayer » qui relance la requête', async () => {
    let requests = 0
    server.use(
      http.get(`${O}/api/v1/auth/clients/`, () => {
        requests += 1
        if (requests === 1)
          return HttpResponse.json(
            { error: { code: 'server_error', message: 'Erreur.' } },
            { status: 500 },
          )
        return HttpResponse.json({ count: 1, next: null, previous: null, results: [CLIENT] })
      }),
    )
    const user = userEvent.setup()
    renderList()

    expect(await screen.findByText('Une erreur est survenue')).toBeTruthy()
    await user.click(screen.getByRole('button', { name: 'Réessayer' }))

    expect(await screen.findByText('Emg PC — Bureau')).toBeTruthy()
    expect(requests).toBe(2)
  })

  it('révoque un client après confirmation (DELETE, puis la liste se met à jour)', async () => {
    let remaining = [CLIENT]
    let deleted: string | null = null
    server.use(
      http.get(`${O}/api/v1/auth/clients/`, () =>
        HttpResponse.json({
          count: remaining.length,
          next: null,
          previous: null,
          results: remaining,
        }),
      ),
      http.delete(`${O}/api/v1/auth/clients/:id/`, ({ params }) => {
        deleted = String(params.id)
        remaining = []
        return new HttpResponse(null, { status: 204 })
      }),
    )
    const user = userEvent.setup()
    renderList()

    await screen.findByText('Emg PC — Bureau')
    await user.click(screen.getByRole('button', { name: 'Révoquer' }))

    // Confirmation : le nom du client est cité, on confirme.
    const dialog = await screen.findByRole('dialog')
    expect(within(dialog).getByText(/« Emg PC — Bureau » ne pourra plus accéder/)).toBeTruthy()
    await user.click(within(dialog).getByRole('button', { name: 'Révoquer' }))

    expect(deleted).toBe(CLIENT.id)
    // La liste est réinterrogée : le client n'apparaît plus.
    expect(await screen.findByText('Aucune application connectée')).toBeTruthy()
  })

  it('affiche une erreur dans la boîte de dialogue si la révocation échoue', async () => {
    server.use(
      http.get(`${O}/api/v1/auth/clients/`, () =>
        HttpResponse.json({ count: 1, next: null, previous: null, results: [CLIENT] }),
      ),
      http.delete(`${O}/api/v1/auth/clients/:id/`, () =>
        HttpResponse.json({ error: { code: 'server_error', message: 'Erreur.' } }, { status: 500 }),
      ),
    )
    const user = userEvent.setup()
    renderList()

    await screen.findByText('Emg PC — Bureau')
    await user.click(screen.getByRole('button', { name: 'Révoquer' }))

    const dialog = await screen.findByRole('dialog')
    await user.click(within(dialog).getByRole('button', { name: 'Révoquer' }))

    expect(
      await within(dialog).findByText(
        'Une erreur est survenue côté serveur. Réessayez dans un instant.',
      ),
    ).toBeTruthy()
  })
})
