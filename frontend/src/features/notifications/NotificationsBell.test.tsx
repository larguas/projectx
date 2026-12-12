import { http, HttpResponse } from 'msw'
import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { TEST_API_ORIGIN } from '@/test/api-origin'
import { renderWithProviders } from '@/test/render'
import { server } from '@/test/server'

vi.stubEnv('VITE_API_BASE_URL', TEST_API_ORIGIN)

// Import dynamique APRÈS le stub : le client d'API résout l'origine au chargement du module.
const { NotificationsBell } = await import('./NotificationsBell')

const O = TEST_API_ORIGIN

function notification(overrides: Record<string, unknown> = {}) {
  return {
    id: 'cccc1111-1111-4111-8111-111111111111',
    type: 'analysis',
    title: 'Analyse terminée',
    message: 'Résultats prêts',
    object_type: 'session',
    object_id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
    read_at: null,
    created_at: '2026-11-24T10:00:00Z',
    ...overrides,
  }
}

function renderBell() {
  return renderWithProviders(
    [
      {
        path: '/app/notifications',
        element: <div>page notifications</div>,
      },
      {
        path: '/app',
        element: <NotificationsBell />,
      },
    ],
    { initialEntries: ['/app'] },
  )
}

describe('NotificationsBell (F18)', () => {
  beforeEach(() => {
    server.use(
      http.get(`${O}/api/v1/notifications/unread-count/`, () => HttpResponse.json({ count: 2 })),
      http.get(`${O}/api/v1/notifications/`, () =>
        HttpResponse.json({
          count: 2,
          next: null,
          previous: null,
          results: [
            notification(),
            notification({
              id: 'cccc2222-2222-4222-8222-222222222222',
              title: 'Invitation de partage',
              object_type: 'grant',
              object_id: 'dddddddd-dddd-4ddd-8ddd-dddddddddddd',
            }),
          ],
        }),
      ),
    )
  })

  it('affiche le compteur de non lus sur la cloche', async () => {
    renderBell()

    expect(await screen.findByText('2')).toBeInTheDocument()
  })

  it('tronque le badge à « 99+ » et aligne le nom accessible sur le texte visible', async () => {
    server.use(
      http.get(`${O}/api/v1/notifications/unread-count/`, () => HttpResponse.json({ count: 108 })),
    )
    renderBell()

    // Règle axe label-content-name-mismatch : le texte visible (« 99+ ») doit
    // faire partie du nom accessible — jamais le compte brut (108).
    expect(await screen.findByText('99+')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Notifications — 99+' })).toBeInTheDocument()
  })

  it('ouvre le panneau déroulant et liste les notifications', async () => {
    renderBell()

    const bell = await screen.findByRole('button', { name: /Notifications/ })
    await userEvent.click(bell)

    expect(await screen.findByText('Analyse terminée')).toBeInTheDocument()
    expect(screen.getByText('Invitation de partage')).toBeInTheDocument()
  })

  it('« Voir tout » navigue vers la page dédiée', async () => {
    renderBell()

    const bell = await screen.findByRole('button', { name: /Notifications/ })
    await userEvent.click(bell)

    const viewAll = await screen.findByText(/Voir tout/)
    await userEvent.click(viewAll)

    await waitFor(() => expect(screen.getByText('page notifications')).toBeInTheDocument())
  })
})
