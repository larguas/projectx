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
const { SetupEditDialog } = await import('./SetupEditDialog')

import { makeSetup } from './testFixtures'

const O = TEST_API_ORIGIN
const SETUP = makeSetup({ name: 'Placement démo', notes: 'Notes initiales' })
const PATCH_URL = `${O}/api/v1/setups/${SETUP.id}/`

function renderDialog() {
  const onOpenChange = vi.fn()
  renderWithProviders([
    {
      path: '*',
      element: (
        <>
          <SetupEditDialog open onOpenChange={onOpenChange} setup={SETUP} />
          <Toaster />
        </>
      ),
    },
  ])
  return { onOpenChange }
}

describe('SetupEditDialog (F09)', () => {
  it('pré-remplit nom et notes ; PATCH du corps modifié, toast et fermeture', async () => {
    const user = userEvent.setup()
    let seenBody: unknown = null
    server.use(
      http.patch(PATCH_URL, async ({ request }) => {
        seenBody = await request.json()
        return HttpResponse.json({ ...SETUP, name: 'Renommé' })
      }),
    )
    const { onOpenChange } = renderDialog()

    // Pré-remplissage à l’ouverture (useEffect piloté par la prop `open`).
    expect(screen.getByLabelText('Nom du placement')).toHaveValue('Placement démo')
    expect(screen.getByLabelText('Notes (optionnelles)')).toHaveValue('Notes initiales')

    await user.clear(screen.getByLabelText('Nom du placement'))
    await user.type(screen.getByLabelText('Nom du placement'), 'Renommé')
    await user.click(screen.getByRole('button', { name: 'Enregistrer' }))

    expect(seenBody).toEqual({ name: 'Renommé', notes: 'Notes initiales' })
    expect(await screen.findByText('Placement mis à jour.')).toBeInTheDocument()
    expect(onOpenChange).toHaveBeenCalledWith(false)
  })

  it('setup figé : 409 setup_frozen → message dédié, le dialogue reste ouvert', async () => {
    const user = userEvent.setup()
    server.use(
      http.patch(PATCH_URL, () =>
        HttpResponse.json(
          { error: { code: 'setup_frozen', message: 'Setup utilisé par une séance.' } },
          { status: 409 },
        ),
      ),
    )
    const { onOpenChange } = renderDialog()

    await user.click(screen.getByRole('button', { name: 'Enregistrer' }))

    expect(
      await screen.findByText(
        'Ce placement est utilisé par une séance et est figé : créez une nouvelle version pour le modifier.',
      ),
    ).toBeInTheDocument()
    expect(onOpenChange).not.toHaveBeenCalledWith(false)
    expect(screen.getByRole('dialog')).toBeInTheDocument()
  })

  it('nom vide : erreur de validation client, aucun appel au backend', async () => {
    const user = userEvent.setup()
    let patchHits = 0
    server.use(
      http.patch(PATCH_URL, () => {
        patchHits += 1
        return HttpResponse.json(SETUP)
      }),
    )
    renderDialog()

    await user.clear(screen.getByLabelText('Nom du placement'))
    await user.click(screen.getByRole('button', { name: 'Enregistrer' }))

    expect(await screen.findByText('Le nom du placement est requis.')).toBeInTheDocument()
    expect(patchHits).toBe(0)
  })
})
