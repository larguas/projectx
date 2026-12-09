import { http, HttpResponse } from 'msw'
import { screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'

import { TEST_API_ORIGIN } from '@/test/api-origin'
import { renderWithProviders } from '@/test/render'
import { server } from '@/test/server'

vi.stubEnv('VITE_API_BASE_URL', TEST_API_ORIGIN)

// Import dynamique APRÈS le stub : le client d'API résout l'origine au chargement du module.
const { SetupDeleteDialog } = await import('./SetupDeleteDialog')

import { makeSetup } from './testFixtures'

const O = TEST_API_ORIGIN

function renderDialog(setup = makeSetup()) {
  const onDeleted = vi.fn()
  const onOpenChange = vi.fn()
  const utils = renderWithProviders([
    {
      path: '*',
      element: (
        <SetupDeleteDialog open onOpenChange={onOpenChange} setup={setup} onDeleted={onDeleted} />
      ),
    },
  ])
  return { ...utils, onDeleted, onOpenChange }
}

/** Compte les DELETE émis vers l'endpoint de suppression. */
function mockDelete(setupId: string, status: number, code?: string) {
  const state = { calls: 0 }
  server.use(
    http.delete(`${O}/api/v1/setups/${setupId}/`, () => {
      state.calls += 1
      if (status === 204) return new HttpResponse(null, { status: 204 })
      return HttpResponse.json(
        { error: { code: code ?? 'setup_frozen', message: 'message brut jamais affiché' } },
        { status },
      )
    }),
  )
  return state
}

describe('SetupDeleteDialog (F09)', () => {
  it('confirme la suppression : DELETE émis, fermeture et notification du parent', async () => {
    const setup = makeSetup()
    const api = mockDelete(setup.id, 204)
    const user = userEvent.setup()
    const { onDeleted, onOpenChange } = renderDialog(setup)

    expect(screen.getByRole('dialog', { name: 'Supprimer le placement' })).toBeInTheDocument()
    // La description cite le placement et sa version (rappel avant action irréversible).
    expect(screen.getByText(/« Placement démo » \(version 1\)/)).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Supprimer' }))

    expect(api.calls).toBe(1)
    expect(onDeleted).toHaveBeenCalledTimes(1)
    expect(onOpenChange).toHaveBeenCalledWith(false)
  })

  it.each([
    ['setup_frozen', 'Ce placement est utilisé par une séance : il ne peut pas être supprimé.'],
    [
      'has_newer_version',
      'Ce placement a des versions plus récentes : supprimez d’abord celles-ci.',
    ],
    ['has_calibrations', 'Ce placement porte des calibrations : il ne peut pas être supprimé.'],
  ])(
    'refus 409 `%s` : message dédié dans le dialogue, jamais le message brut',
    async (code, message) => {
      const setup = makeSetup()
      const api = mockDelete(setup.id, 409, code)
      const user = userEvent.setup()
      const { onDeleted } = renderDialog(setup)

      await user.click(screen.getByRole('button', { name: 'Supprimer' }))

      const alert = await screen.findByRole('alert')
      expect(alert).toHaveTextContent(message)
      expect(alert).not.toHaveTextContent('message brut')
      expect(onDeleted).not.toHaveBeenCalled()
      // Le dialogue reste ouvert : l'erreur se corrige éventuellement ici même.
      expect(screen.getByRole('dialog')).toBeInTheDocument()
      expect(api.calls).toBe(1)
    },
  )

  it('annuler : aucun DELETE émis', async () => {
    const setup = makeSetup()
    const api = mockDelete(setup.id, 204)
    const user = userEvent.setup()
    const { onDeleted, onOpenChange } = renderDialog(setup)

    // Deux « Fermer » : l'annulation du pied puis la croix sr-only du dialog
    // (rendue après les children) — la première est le bouton du pied.
    const [cancel] = screen.getAllByRole('button', { name: 'Fermer' })
    await user.click(cancel)

    expect(api.calls).toBe(0)
    expect(onDeleted).not.toHaveBeenCalled()
    expect(onOpenChange).toHaveBeenCalledWith(false)
  })
})
