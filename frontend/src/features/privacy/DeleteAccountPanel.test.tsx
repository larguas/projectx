import { http, HttpResponse } from 'msw'
import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { TEST_API_ORIGIN } from '@/test/api-origin'
import { renderWithProviders } from '@/test/render'
import { server } from '@/test/server'

vi.stubEnv('VITE_API_BASE_URL', TEST_API_ORIGIN)

// Session locale et navigation : mockés pour vérifier la déconnexion propre.
const state = vi.hoisted(() => ({
  signOutLocal: vi.fn(),
  setActiveAthlete: vi.fn(),
  navigate: vi.fn(),
}))

vi.mock('@/features/authentication/refresh', () => ({
  signOutLocal: state.signOutLocal,
}))

vi.mock('@/stores/activeAthleteStore', () => ({
  useActiveAthleteStore: {
    getState: () => ({ setActiveAthlete: state.setActiveAthlete }),
  },
}))

vi.mock('react-router', async (importOriginal) => {
  const original = await importOriginal<typeof import('react-router')>()
  return {
    ...original,
    useNavigate: () => state.navigate,
  }
})

const { DeleteAccountPanel } = await import('./DeleteAccountPanel')

const O = TEST_API_ORIGIN

function renderPanel() {
  return renderWithProviders([{ path: '/app/privacy/delete', element: <DeleteAccountPanel /> }], {
    initialEntries: ['/app/privacy/delete'],
  })
}

describe('Supprimer mon compte (F20)', () => {
  beforeEach(() => {
    state.signOutLocal.mockClear()
    state.setActiveAthlete.mockClear()
    state.navigate.mockClear()
  })

  it('le bouton reste désactivé tant que le mot de passe est trop court', () => {
    renderPanel()

    const button = screen.getByRole('button', { name: /Supprimer mon compte/ })
    expect(button).toHaveProperty('disabled', true)
  })

  it('confirmation invalide : le backend renvoie invalid_confirmation, le message ciblé', async () => {
    server.use(
      http.delete(`${O}/api/v1/privacy/account/`, () =>
        HttpResponse.json(
          { error: { code: 'invalid_confirmation', message: 'Mot de confirmation incorrect.' } },
          { status: 400 },
        ),
      ),
    )
    const user = userEvent.setup()
    renderPanel()

    await user.type(screen.getByLabelText('Mot de passe'), 'motdepasse-correct')
    await user.click(screen.getByRole('button', { name: /Supprimer mon compte/ }))

    await screen.findByRole('dialog')
    await user.type(screen.getByLabelText('Mot de confirmation', { selector: 'input' }), 'FAUX-MOT')
    await user.click(screen.getByRole('button', { name: 'Supprimer définitivement' }))

    expect(await screen.findByText('Saisie incorrecte du mot de confirmation.')).toBeTruthy()
    // Aucune déconnexion : le compte existe toujours.
    expect(state.signOutLocal).not.toHaveBeenCalled()
    expect(state.navigate).not.toHaveBeenCalled()
  })

  it('mot de passe invalide : le backend renvoie invalid_password', async () => {
    server.use(
      http.delete(`${O}/api/v1/privacy/account/`, () =>
        HttpResponse.json(
          { error: { code: 'invalid_password', message: 'Mot de passe incorrect.' } },
          { status: 400 },
        ),
      ),
    )
    const user = userEvent.setup()
    renderPanel()

    await user.type(screen.getByLabelText('Mot de passe'), 'faux-mot-de-passe')
    await user.click(screen.getByRole('button', { name: /Supprimer mon compte/ }))

    await screen.findByRole('dialog')
    await user.type(
      screen.getByLabelText('Mot de confirmation', { selector: 'input' }),
      'SUPPRIMER',
    )
    await user.click(screen.getByRole('button', { name: 'Supprimer définitivement' }))

    expect(await screen.findByText('Mot de passe incorrect.')).toBeTruthy()
    expect(state.signOutLocal).not.toHaveBeenCalled()
  })

  it('succès : déconnexion propre, athlète actif effacé, redirection /login', async () => {
    server.use(
      http.delete(`${O}/api/v1/privacy/account/`, () => new HttpResponse(null, { status: 204 })),
    )
    const user = userEvent.setup()
    renderPanel()

    await user.type(screen.getByLabelText('Mot de passe'), 'motdepasse-correct')
    await user.click(screen.getByRole('button', { name: /Supprimer mon compte/ }))

    await screen.findByRole('dialog')
    await user.type(
      screen.getByLabelText('Mot de confirmation', { selector: 'input' }),
      'SUPPRIMER',
    )
    await user.click(screen.getByRole('button', { name: 'Supprimer définitivement' }))

    await waitFor(() => expect(state.signOutLocal).toHaveBeenCalledTimes(1))
    expect(state.setActiveAthlete).toHaveBeenCalledWith(null)
    expect(state.navigate).toHaveBeenCalledWith('/login', { replace: true })
  })
})
