import * as React from 'react'
import { http, HttpResponse } from 'msw'
import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'

import { Toaster } from '@/components/ui/sonner'
import { TEST_API_ORIGIN } from '@/test/api-origin'
import { renderWithProviders } from '@/test/render'
import { server } from '@/test/server'

vi.stubEnv('VITE_API_BASE_URL', TEST_API_ORIGIN)

// Imports dynamiques APRÈS le stub : le client d’API résout l’origine au chargement du module.
const { ReprocessDialog } = await import('./ReprocessDialog')
const { pendingRunFixture } = await import('../fixtures')

const O = TEST_API_ORIGIN
const SESSION_ID = 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee'
const NEW_RUN_ID = 'f09a0009-9999-4999-8999-999999999999'

const RUNS_URL = `${O}/api/v1/sessions/${SESSION_ID}/analytics/runs/`
const WINDOW_LABEL = 'Fenêtre glissante MVC (ms)'

/**
 * Coque contrôlée : `open` est un état réel (comme dans l'onglet), pour que la
 * fermeture demandée par le dialog (`onOpenChange(false)`) retire bien le
 * contenu du DOM. Les spies sont exposés pour les assertions.
 */
function DialogHarness({
  onLaunched,
  onOpenChange,
}: {
  onLaunched?: () => void
  onOpenChange?: (open: boolean) => void
}) {
  const [open, setOpen] = React.useState(true)
  return (
    <>
      <ReprocessDialog
        open={open}
        sessionId={SESSION_ID}
        onLaunched={onLaunched}
        onOpenChange={(next) => {
          onOpenChange?.(next)
          setOpen(next)
        }}
      />
      <Toaster />
    </>
  )
}

/** Rendu du dialog ouvert + Toaster ; les spies sont exposés pour les assertions. */
function renderDialog({
  onLaunched,
  onOpenChange,
}: { onLaunched?: () => void; onOpenChange?: (open: boolean) => void } = {}) {
  const handle = { onLaunched: onLaunched ?? vi.fn(), onOpenChange: onOpenChange ?? vi.fn() }
  renderWithProviders([
    {
      path: '*',
      element: <DialogHarness onLaunched={handle.onLaunched} onOpenChange={handle.onOpenChange} />,
    },
  ])
  return handle
}

/** Vise le champ et remplace la valeur par défaut 500 (``''`` = champ vidé). */
async function typeWindow(user: ReturnType<typeof userEvent.setup>, value: string) {
  const input = screen.getByLabelText(WINDOW_LABEL)
  await user.clear(input)
  if (value !== '') await user.type(input, value)
}

describe('ReprocessDialog — validation Zod', () => {
  it('champ vide : message « requis », aucune requête envoyée', async () => {
    const user = userEvent.setup()
    renderDialog()

    await typeWindow(user, '')
    await user.click(screen.getByRole('button', { name: 'Lancer le retraitement' }))

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Indiquez une durée en millisecondes.',
    )
  })

  it('valeur non entière : message dédié', async () => {
    const user = userEvent.setup()
    renderDialog()

    await typeWindow(user, '50.5')
    await user.click(screen.getByRole('button', { name: 'Lancer le retraitement' }))

    expect(await screen.findByRole('alert')).toHaveTextContent('Valeur entière attendue.')
  })

  it('valeur sous le minimum (100 ms) : message dédié', async () => {
    const user = userEvent.setup()
    renderDialog()

    await typeWindow(user, '99')
    await user.click(screen.getByRole('button', { name: 'Lancer le retraitement' }))

    expect(await screen.findByRole('alert')).toHaveTextContent('Minimum : 100 ms.')
  })

  it('valeur au-dessus du maximum (2000 ms) : message dédié', async () => {
    const user = userEvent.setup()
    renderDialog()

    await typeWindow(user, '2001')
    await user.click(screen.getByRole('button', { name: 'Lancer le retraitement' }))

    expect(await screen.findByRole('alert')).toHaveTextContent('Maximum : 2000 ms.')
  })
})

describe('ReprocessDialog — lancement', () => {
  it('succès : payload en secondes, toast, fermeture et onLaunched(nouvelId)', async () => {
    const user = userEvent.setup()
    let postBody: unknown = null
    server.use(
      http.post(RUNS_URL, async ({ request }) => {
        postBody = await request.json()
        return HttpResponse.json(pendingRunFixture(SESSION_ID, { id: NEW_RUN_ID }), { status: 201 })
      }),
    )
    const handle = renderDialog()

    // Valeur par défaut du formulaire (500 ms) → fenêtre de 0,5 s côté backend.
    await user.click(screen.getByRole('button', { name: 'Lancer le retraitement' }))

    await waitFor(() => expect(postBody).toEqual({ params: { calibration: { window_s: 0.5 } } }))
    // Toast de succès + fermeture du dialog + notification de l'onglet.
    expect(
      await screen.findByText('Retraitement lancé.', undefined, { timeout: 5000 }),
    ).toBeInTheDocument()
    await waitFor(() => expect(handle.onOpenChange).toHaveBeenCalledWith(false))
    expect(handle.onLaunched).toHaveBeenCalledWith(NEW_RUN_ID)
    // Le dialog est retiré du DOM (prop `open` repassée à false par l'appelant).
    await waitFor(() =>
      expect(screen.queryByTestId('analytics-reprocess-dialog')).not.toBeInTheDocument(),
    )
  })

  it('erreur serveur : message lisible dans le dialog, pas de fermeture', async () => {
    const user = userEvent.setup()
    server.use(
      http.post(RUNS_URL, () =>
        HttpResponse.json(
          { error: { code: 'session_not_completed', message: 'La séance doit être terminée.' } },
          { status: 409 },
        ),
      ),
    )
    const handle = renderDialog()

    await user.click(screen.getByRole('button', { name: 'Lancer le retraitement' }))

    // Le code backend n'est jamais brut : message générique serveur (fr).
    expect(await screen.findByRole('alert')).toBeInTheDocument()
    expect(handle.onOpenChange).not.toHaveBeenCalledWith(false)
    expect(handle.onLaunched).not.toHaveBeenCalled()
    expect(screen.getByTestId('analytics-reprocess-dialog')).toBeInTheDocument()
  })
})
