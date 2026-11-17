import { http, HttpResponse } from 'msw'
import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'

import { Toaster } from '@/components/ui/sonner'
import { TEST_API_ORIGIN } from '@/test/api-origin'
import { renderWithProviders } from '@/test/render'
import { server } from '@/test/server'

vi.stubEnv('VITE_API_BASE_URL', TEST_API_ORIGIN)

// Import dynamique APRÈS le stub : le client d’API résout l’origine au chargement du module.
const { AnnotationsTab } = await import('./AnnotationsTab')

const O = TEST_API_ORIGIN
const SESSION_ID = 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee'
const ANNOTATIONS_URL = `${O}/api/v1/sessions/${SESSION_ID}/annotations/`

/** Détail minimal : seul `status` et `editable` pilotent l'onglet. */
function makeSession(overrides: Record<string, unknown> = {}) {
  return { status: 'completed', editable: true, ...overrides }
}

const ANNOTATION = {
  id: 'ann-1',
  kind: 'note',
  offset_ms: 5000,
  text: 'Ancienne note',
  metadata: null,
  created_at: '2026-11-17T08:01:00Z',
}

/**
 * Rendu de l'onglet avec un « store » en mémoire : le GET renvoie le contenu
 * courant et les écritures (POST/PATCH/DELETE) le mettent à jour, comme le ferait
 * le backend — les invalidations TanStack Query rechargent la liste.
 */
function renderTab(session: Record<string, unknown>, initial: (typeof ANNOTATION)[] = []) {
  const store: Record<string, unknown>[] = [...initial]
  server.use(
    http.get(ANNOTATIONS_URL, () =>
      HttpResponse.json({ count: store.length, next: null, previous: null, results: store }),
    ),
    http.post(ANNOTATIONS_URL, async ({ request }) => {
      const body = (await request.json()) as Record<string, unknown>
      const created = { id: 'ann-new', metadata: null, created_at: '2026-11-17T08:05:00Z', ...body }
      store.push(created)
      return HttpResponse.json(created, { status: 201 })
    }),
    http.patch(`${ANNOTATIONS_URL}:aid/`, async ({ params, request }) => {
      const body = (await request.json()) as Record<string, unknown>
      const index = store.findIndex((entry) => entry.id === params.aid)
      if (index === -1)
        return HttpResponse.json(
          { error: { code: 'not_found', message: 'Introuvable.' } },
          { status: 404 },
        )
      store[index] = { ...store[index], ...body }
      return HttpResponse.json(store[index])
    }),
    http.delete(`${ANNOTATIONS_URL}:aid/`, ({ params }) => {
      const index = store.findIndex((entry) => entry.id === params.aid)
      if (index !== -1) store.splice(index, 1)
      return new HttpResponse(null, { status: 204 })
    }),
  )

  return renderWithProviders(
    [
      {
        path: '*',
        element: (
          <>
            <AnnotationsTab sessionId={SESSION_ID} session={session as never} />
            <Toaster />
          </>
        ),
      },
    ],
    { initialEntries: [`/app/sessions/${SESSION_ID}`] },
  )
}

describe('AnnotationsTab — droits et statuts', () => {
  it('séance `created` : annotations bloquées, message dédié', async () => {
    renderTab(makeSession({ status: 'created' }))
    expect(
      await screen.findByText(/seront possibles une fois l’enregistrement démarré/i),
    ).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Enregistrer/ })).not.toBeInTheDocument()
  })

  it('séance annulée : annotations refusées, message dédié', async () => {
    renderTab(makeSession({ status: 'cancelled' }))
    expect(await screen.findByText(/annulée ne peut plus être annotée/i)).toBeInTheDocument()
  })

  it('séance terminée en lecture seule : bandeau, pas de formulaire', async () => {
    renderTab(makeSession({ editable: false }))
    expect(await screen.findByText(/lecture seule/i)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Enregistrer/ })).not.toBeInTheDocument()
  })
})

describe('AnnotationsTab — CRUD', () => {
  it('ajout : POST du corps, toast et ligne dans la liste', async () => {
    const user = userEvent.setup()
    renderTab(makeSession())

    await screen.findByText(/Aucune annotation/)
    const offset = screen.getByLabelText(/Décalage depuis le début/)
    await user.clear(offset)
    await user.type(offset, '15000')
    await user.type(screen.getByLabelText('Texte'), 'Série 1')
    await user.click(screen.getByRole('button', { name: /Enregistrer/ }))

    expect(
      await screen.findByText('Annotation enregistrée.', undefined, { timeout: 5000 }),
    ).toBeInTheDocument()
    const row = await screen.findByText('Série 1', undefined, { timeout: 5000 })
    expect(within(row.closest('li') as HTMLElement).getByText('00:15')).toBeInTheDocument()
    expect(screen.queryByText(/Aucune annotation/)).not.toBeInTheDocument()
  })

  it('édition : valeurs pré-remplies, PATCH et décalage mis à jour', async () => {
    const user = userEvent.setup()
    renderTab(makeSession(), [ANNOTATION])

    expect(await screen.findByText('00:05')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: /Modifier l’annotation/ }))

    const dialog = await screen.findByRole('dialog')
    expect(within(dialog).getByLabelText(/Décalage depuis le début/)).toHaveValue(5000)
    await user.clear(within(dialog).getByLabelText(/Décalage depuis le début/))
    await user.type(within(dialog).getByLabelText(/Décalage depuis le début/), '7000')
    await user.click(within(dialog).getByRole('button', { name: /Enregistrer/ }))

    expect(
      await screen.findByText('Annotation enregistrée.', undefined, { timeout: 5000 }),
    ).toBeInTheDocument()
    await waitFor(() => expect(screen.getByText('00:07')).toBeInTheDocument(), { timeout: 5000 })
  })

  it('suppression : confirmation, DELETE et retour à l’état vide', async () => {
    const user = userEvent.setup()
    renderTab(makeSession(), [ANNOTATION])

    expect(await screen.findByText('Ancienne note')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: /Supprimer l’annotation/ }))

    const dialog = await screen.findByRole('dialog')
    await user.click(within(dialog).getByRole('button', { name: 'Supprimer' }))

    expect(
      await screen.findByText('Annotation supprimée.', undefined, { timeout: 5000 }),
    ).toBeInTheDocument()
    expect(
      await screen.findByText(/Aucune annotation/, undefined, { timeout: 5000 }),
    ).toBeInTheDocument()
  })
})

describe('AnnotationsTab — erreurs backend', () => {
  it('409 : message dédié (jamais brut)', async () => {
    const user = userEvent.setup()
    renderTab(makeSession())
    server.use(
      http.post(ANNOTATIONS_URL, () =>
        HttpResponse.json(
          { error: { code: 'conflict', message: 'Annotations refusées : la séance est annulée.' } },
          { status: 409 },
        ),
      ),
    )

    await user.type(screen.getByLabelText('Texte'), 'Trop tard')
    await user.click(await screen.findByRole('button', { name: /Enregistrer/ }))

    expect(
      await screen.findByText(/ne sont possibles que pendant l’enregistrement/i, undefined, {
        timeout: 5000,
      }),
    ).toBeInTheDocument()
    expect(screen.queryByText(/Annotations refusées/)).not.toBeInTheDocument()
  })

  it('400 : erreur de champ rattachée au champ concerné', async () => {
    const user = userEvent.setup()
    renderTab(makeSession())
    server.use(
      http.post(ANNOTATIONS_URL, () =>
        HttpResponse.json(
          {
            error: {
              code: 'validation',
              message: 'Données invalides.',
              details: { offset_ms: ['Valeur requise.'] },
            },
          },
          { status: 400 },
        ),
      ),
    )

    await user.click(await screen.findByRole('button', { name: /Enregistrer/ }))
    expect(
      await screen.findByText('Valeur requise.', undefined, { timeout: 5000 }),
    ).toBeInTheDocument()
  })
})
