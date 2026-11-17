import { http, HttpResponse } from 'msw'
import { screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'

import { Toaster } from '@/components/ui/sonner'
import { TEST_API_ORIGIN } from '@/test/api-origin'
import { renderWithProviders } from '@/test/render'
import { server } from '@/test/server'

vi.stubEnv('VITE_API_BASE_URL', TEST_API_ORIGIN)

// Import dynamique APRÈS le stub : le client d’API résout l’origine au chargement du module.
const { SetupNewVersionDialog } = await import('./SetupNewVersionDialog')

import { makeSetup } from './testFixtures'

const O = TEST_API_ORIGIN
// Versions distinctes par test : le store global de sonner conserve les toasts
// du test précédent (durée 5 s) et un Toaster monté plus tard les rejoue — des
// textes identiques rendraient `findByText` ambigu.
const SETUP_V1 = makeSetup({ version: 1 })
const SETUP_V5 = makeSetup({ version: 5 })
const NEW_ID = '9f9e0000-0000-4000-8000-000000000002'

function renderDialog(setup: typeof SETUP_V1) {
  const onOpenChange = vi.fn()
  const onCreated = vi.fn()
  renderWithProviders([
    {
      path: '*',
      element: (
        <>
          <SetupNewVersionDialog
            open
            onOpenChange={onOpenChange}
            setup={setup}
            onCreated={onCreated}
          />
          <Toaster />
        </>
      ),
    },
  ])
  return { onOpenChange, onCreated }
}

describe('SetupNewVersionDialog (F09)', () => {
  it('crée la version suivante sans rattachement : placement_unchanged false', async () => {
    const user = userEvent.setup()
    let seenBody: unknown = null
    server.use(
      http.post(`${O}/api/v1/setups/${SETUP_V1.id}/new-version/`, async ({ request }) => {
        seenBody = await request.json()
        return HttpResponse.json(
          { ...SETUP_V1, id: NEW_ID, version: 2, parent: SETUP_V1.id },
          { status: 201 },
        )
      }),
    )
    const { onOpenChange, onCreated } = renderDialog(SETUP_V1)

    await user.click(screen.getByRole('button', { name: 'Créer la version' }))

    expect(seenBody).toEqual({ placement_unchanged: false })
    expect(await screen.findByText('Version 2 créée.')).toBeInTheDocument()
    expect(onCreated).toHaveBeenCalledWith(NEW_ID)
    expect(onOpenChange).toHaveBeenCalledWith(false)
  })

  it('case « placement inchangé » cochée : placement_unchanged true dans le corps', async () => {
    const user = userEvent.setup()
    let seenBody: unknown = null
    server.use(
      http.post(`${O}/api/v1/setups/${SETUP_V5.id}/new-version/`, async ({ request }) => {
        seenBody = await request.json()
        return HttpResponse.json(
          { ...SETUP_V5, id: NEW_ID, version: 6, parent: SETUP_V5.id },
          { status: 201 },
        )
      }),
    )
    renderDialog(SETUP_V5)

    await user.click(screen.getByRole('checkbox'))
    await user.click(screen.getByRole('button', { name: 'Créer la version' }))

    expect(seenBody).toEqual({ placement_unchanged: true })
    expect(await screen.findByText('Version 6 créée.')).toBeInTheDocument()
  })

  it('403 : message dédié, le dialogue reste ouvert et aucun callback de création', async () => {
    const user = userEvent.setup()
    server.use(
      http.post(`${O}/api/v1/setups/${SETUP_V1.id}/new-version/`, () =>
        HttpResponse.json({ error: { code: 'forbidden', message: 'Interdit.' } }, { status: 403 }),
      ),
    )
    const { onOpenChange, onCreated } = renderDialog(SETUP_V1)

    await user.click(screen.getByRole('button', { name: 'Créer la version' }))

    expect(
      await screen.findByText(
        'Vous n’avez pas les droits pour effectuer cette action sur ce placement.',
      ),
    ).toBeInTheDocument()
    expect(onCreated).not.toHaveBeenCalled()
    expect(onOpenChange).not.toHaveBeenCalledWith(false)
    expect(screen.getByRole('dialog')).toBeInTheDocument()
  })
})
