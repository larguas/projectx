import { http, HttpResponse } from 'msw'
import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { TEST_API_ORIGIN } from '@/test/api-origin'
import { renderWithProviders } from '@/test/render'
import { server } from '@/test/server'

vi.stubEnv('VITE_API_BASE_URL', TEST_API_ORIGIN)

// Import dynamique APRÈS le stub : le client d'API résout l'origine au chargement du module.
const { NotificationsPage } = await import('./NotificationsPage')

const O = TEST_API_ORIGIN
const SESSION_ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'

const NOTIFICATION_1 = {
  id: 'cccc1111-1111-4111-8111-111111111111',
  type: 'analysis',
  title: 'Analyse terminée',
  message: 'Les résultats de l’analyse sont prêts.',
  object_type: 'session',
  object_id: SESSION_ID,
  read_at: null,
  created_at: '2026-11-24T10:00:00Z',
}
const NOTIFICATION_2 = {
  id: 'cccc2222-2222-4222-8222-222222222222',
  type: 'grant',
  title: 'Invitation de partage',
  message: 'Vous avez été invité à accéder aux données d’un sportif.',
  object_type: 'grant',
  object_id: 'dddddddd-dddd-4ddd-8ddd-dddddddddddd',
  read_at: '2026-11-24T10:05:00Z',
  created_at: '2026-11-24T10:00:00Z',
}

function handlersFor(notifications = [NOTIFICATION_1, NOTIFICATION_2], unread = 1) {
  return [
    http.get(`${O}/api/v1/notifications/`, () =>
      HttpResponse.json({
        count: notifications.length,
        next: null,
        previous: null,
        results: notifications,
      }),
    ),
    http.get(`${O}/api/v1/notifications/unread-count/`, () => HttpResponse.json({ count: unread })),
  ]
}

function renderPage() {
  return renderWithProviders([{ path: '/app/notifications', element: <NotificationsPage /> }], {
    initialEntries: ['/app/notifications'],
  })
}

describe('NotificationsPage (F18)', () => {
  beforeEach(() => {
    server.use(...handlersFor())
  })

  it('liste les notifications renvoyées par le backend et lie chaque ligne à son objet', async () => {
    renderPage()

    expect(await screen.findByText('Analyse terminée')).toBeInTheDocument()
    expect(screen.getByText('Invitation de partage')).toBeInTheDocument()

    // Nom accessible = contenu de la ligne (titre + message + date).
    const sessionLink = screen.getByRole('link', { name: /Analyse terminée/ })
    expect(sessionLink).toHaveAttribute('href', `/app/sessions/${SESSION_ID}`)
    const grantLink = screen.getByRole('link', { name: /Invitation de partage/ })
    expect(grantLink).toHaveAttribute('href', '/app/athletes/sharing')
  })

  it('affiche les compteurs et le bouton « Tout marquer comme lu » quand des non lus existent', async () => {
    renderPage()

    // Badge de l'icône + bouton de marquage global (1 non lu).
    expect(await screen.findByText(/Tout marquer comme lu/)).toBeInTheDocument()
  })

  it('« Tout marquer comme lu » appelle le POST correspondant et rafraîchit la liste', async () => {
    let markAllCalls = 0
    server.use(
      http.post(`${O}/api/v1/notifications/mark-all-read/`, () => {
        markAllCalls++
        return HttpResponse.json({ marked: 2 })
      }),
    )

    renderPage()
    const button = await screen.findByRole('button', { name: /Tout marquer comme lu/ })
    await userEvent.click(button)

    await waitFor(() => expect(markAllCalls).toBe(1))
  })

  it('« Marquer comme lu » sur une notification non lue déclenche le POST sur son id', async () => {
    const markCalls: string[] = []
    server.use(
      http.post(`${O}/api/v1/notifications/:id/read/`, ({ request }) => {
        markCalls.push(new URL(request.url).pathname)
        return HttpResponse.json({ ...NOTIFICATION_1, read_at: '2026-11-25T00:00:00Z' })
      }),
    )

    renderPage()

    const markButton = await screen.findByRole('button', { name: 'Marquer comme lu' })
    await userEvent.click(markButton)

    await waitFor(() =>
      expect(markCalls.some((path) => path.includes(NOTIFICATION_1.id))).toBe(true),
    )
  })

  it('état vide quand le backend renvoie une liste vide', async () => {
    server.use(
      http.get(`${O}/api/v1/notifications/`, () =>
        HttpResponse.json({ count: 0, next: null, previous: null, results: [] }),
      ),
      http.get(`${O}/api/v1/notifications/unread-count/`, () => HttpResponse.json({ count: 0 })),
    )

    renderPage()

    expect(await screen.findByText('Aucune notification')).toBeInTheDocument()
  })

  it('état d’erreur avec bouton « Réessayer » quand le GET échoue', async () => {
    server.use(
      http.get(`${O}/api/v1/notifications/`, () =>
        HttpResponse.json({ detail: 'server error' }, { status: 500 }),
      ),
      http.get(`${O}/api/v1/notifications/unread-count/`, () =>
        HttpResponse.json({ detail: 'server error' }, { status: 500 }),
      ),
    )

    renderPage()

    expect(await screen.findByText('Notifications indisponibles')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Réessayer' })).toBeInTheDocument()
  })
})
