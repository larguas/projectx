import { http, HttpResponse } from 'msw'
import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'

import { TEST_API_ORIGIN } from '@/test/api-origin'
import { renderWithProviders } from '@/test/render'
import { server } from '@/test/server'

vi.stubEnv('VITE_API_BASE_URL', TEST_API_ORIGIN)

const { ExportPanel } = await import('./ExportPanel')

const O = TEST_API_ORIGIN
const JOB_ID = 'e0000000-aaaa-4bbb-8ccc-d00000000001'
const JOB_URL = `${O}/api/v1/privacy/export/${JOB_ID}/`

function exportJob(overrides: Record<string, unknown> = {}) {
  return {
    id: JOB_ID,
    status: 'completed',
    include_audit: true,
    created_at: '2026-11-25T10:00:00Z',
    started_at: '2026-11-25T10:00:05Z',
    finished_at: '2026-11-25T10:00:30Z',
    error: null,
    ...overrides,
  }
}

function renderPanel() {
  return renderWithProviders([{ path: '/app/privacy/export', element: <ExportPanel /> }], {
    initialEntries: ['/app/privacy/export'],
  })
}

describe('Exporter mes données (F20)', () => {
  it('demande un export : 202 → suivi → téléchargement de l’archive', async () => {
    let createdWith: Record<string, unknown> | null = null
    server.use(
      http.post(`${O}/api/v1/privacy/export/`, async ({ request }) => {
        createdWith = (await request.json()) as Record<string, unknown>
        return HttpResponse.json({ id: JOB_ID, status: 'completed' }, { status: 202 })
      }),
      http.get(JOB_URL, () => HttpResponse.json(exportJob())),
    )
    const user = userEvent.setup()
    renderPanel()

    await user.click(screen.getByRole('button', { name: 'Exporter mes données' }))

    await waitFor(() => expect(createdWith).toMatchObject({ include_audit: true }))
    // Badge « Terminé » + téléchargement authentifié.
    expect(await screen.findByText('Terminé')).toBeTruthy()
    expect(await screen.findByRole('button', { name: 'Télécharger l’archive (.zip)' })).toBeTruthy()
  })

  it('suivi en échec : « Exporter à nouveau » relance la demande', async () => {
    let postCalls = 0
    server.use(
      http.post(`${O}/api/v1/privacy/export/`, () => {
        postCalls += 1
        return HttpResponse.json({ id: JOB_ID, status: 'failed' }, { status: 202 })
      }),
      http.get(JOB_URL, () =>
        HttpResponse.json(exportJob({ status: 'failed', finished_at: null, error: 'boom' })),
      ),
    )
    const user = userEvent.setup()
    renderPanel()

    await user.click(screen.getByRole('button', { name: 'Exporter mes données' }))

    await screen.findByText('Échoué')
    await user.click(screen.getByRole('button', { name: 'Exporter à nouveau' }))

    await waitFor(() => expect(postCalls).toBe(2))
  })

  it('erreur à la création : toast, aucune demande parasite', async () => {
    let postCalls = 0
    server.use(
      http.post(`${O}/api/v1/privacy/export/`, () => {
        postCalls += 1
        return HttpResponse.json({ error: { code: 'forbidden', message: 'boom' } }, { status: 403 })
      }),
    )
    const user = userEvent.setup()
    renderPanel()

    await user.click(screen.getByRole('button', { name: 'Exporter mes données' }))

    await waitFor(() => expect(postCalls).toBe(1))
    // Le suivi n'apparaît jamais : on reste sur la demande.
    expect(screen.queryByText('Suivi de la demande')).toBeNull()
  })
})
