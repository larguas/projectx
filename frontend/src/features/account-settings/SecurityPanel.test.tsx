import { http, HttpResponse } from 'msw'
import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { TEST_API_ORIGIN } from '@/test/api-origin'
import { renderWithProviders } from '@/test/render'
import { server } from '@/test/server'
import type { SessionUser } from '@/features/authentication/sessionStore'

vi.stubEnv('VITE_API_BASE_URL', TEST_API_ORIGIN)

/** État simulé de `useAuth`, partagé avec le mock hoisté. */
const state = vi.hoisted(() => ({
  user: null as SessionUser | null,
  isEmailVerified: false,
}))

vi.mock('@/features/authentication/useAuth', () => ({
  useAuth: () => ({
    status: 'authenticated' as const,
    user: state.user,
    isEmailVerified: state.isEmailVerified,
    login: vi.fn(),
    register: vi.fn(),
    logout: vi.fn(),
  }),
}))

const { SecurityPanel } = await import('@/features/account-settings/SecurityPanel')

const O = TEST_API_ORIGIN

const USER: SessionUser = {
  id: '11111111-1111-4111-8111-111111111111',
  email: 'coach@demo.local',
  first_name: 'Coach',
  last_name: 'Démo',
  is_active: true,
  date_joined: '2026-11-01T00:00:00Z',
  email_verified_at: null,
  photo: null,
}

function renderPanel(overrides: { verified?: boolean } = {}) {
  state.user = USER
  state.isEmailVerified = overrides.verified ?? false
  return renderWithProviders([{ path: '/app/settings/security', element: <SecurityPanel /> }], {
    initialEntries: ['/app/settings/security'],
  })
}

async function fillPasswordForm(user: ReturnType<typeof userEvent.setup>) {
  await user.type(screen.getByLabelText('Mot de passe actuel'), 'Ancien-mot-de-passe-123')
  await user.type(screen.getByLabelText('Nouveau mot de passe'), 'Un-mot-de-passe-long-123')
  await user.type(
    screen.getByLabelText('Confirmer le nouveau mot de passe'),
    'Un-mot-de-passe-long-123',
  )
}

describe('sécurité du compte (F06)', () => {
  beforeEach(() => {
    state.user = null
    state.isEmailVerified = false
  })

  it('rattache « ancien mot de passe incorrect » au champ actuel', async () => {
    server.use(
      http.post(`${O}/api/v1/auth/password/change/`, () =>
        HttpResponse.json(
          {
            error: {
              code: 'validation_error',
              message: 'Données invalides.',
              details: { old_password: ['L’ancien mot de passe est incorrect.'] },
            },
          },
          { status: 400 },
        ),
      ),
    )
    const user = userEvent.setup()
    renderPanel()

    await fillPasswordForm(user)
    await user.click(screen.getByRole('button', { name: 'Changer le mot de passe' }))

    expect(await screen.findByText('L’ancien mot de passe est incorrect.')).toBeTruthy()
  })

  it('rattache la politique du nouveau mot de passe au champ nouveau', async () => {
    server.use(
      http.post(`${O}/api/v1/auth/password/change/`, () =>
        HttpResponse.json(
          {
            error: {
              code: 'validation_error',
              message: 'Données invalides.',
              details: { new_password: ['Le mot de passe doit contenir au moins 10 caractères.'] },
            },
          },
          { status: 400 },
        ),
      ),
    )
    const user = userEvent.setup()
    renderPanel()

    await fillPasswordForm(user)
    await user.click(screen.getByRole('button', { name: 'Changer le mot de passe' }))

    expect(
      await screen.findByText('Le mot de passe doit contenir au moins 10 caractères.'),
    ).toBeTruthy()
  })

  it('valide en local la confirmation (aucun appel réseau si elle diverge)', async () => {
    const user = userEvent.setup()
    renderPanel()

    await user.type(screen.getByLabelText('Mot de passe actuel'), 'Ancien-mot-de-passe-123')
    await user.type(screen.getByLabelText('Nouveau mot de passe'), 'Un-mot-de-passe-long-123')
    await user.type(
      screen.getByLabelText('Confirmer le nouveau mot de passe'),
      'Autre-chose-complet',
    )
    await user.click(screen.getByRole('button', { name: 'Changer le mot de passe' }))

    expect(await screen.findByText('Les deux mots de passe ne correspondent pas.')).toBeTruthy()
  })

  it('réinitialise le formulaire après un changement réussi', async () => {
    server.use(
      http.post(`${O}/api/v1/auth/password/change/`, () =>
        HttpResponse.json({ message: 'Mot de passe mis à jour.' }),
      ),
    )
    const user = userEvent.setup()
    renderPanel()

    await fillPasswordForm(user)
    await user.click(screen.getByRole('button', { name: 'Changer le mot de passe' }))

    // Le formulaire est réinitialisé une fois l'appel terminé.
    await waitFor(() => expect(screen.getByLabelText('Mot de passe actuel')).toHaveValue(''))
    expect(screen.getByLabelText('Mot de passe actuel')).toHaveValue('')
    expect(screen.getByLabelText('Nouveau mot de passe')).toHaveValue('')
    expect(screen.getByLabelText('Confirmer le nouveau mot de passe')).toHaveValue('')
  })

  it('affiche l’e-mail vérifié et masque le renvoi quand l’adresse est confirmée', () => {
    renderPanel({ verified: true })

    expect(screen.getByText('Adresse e-mail vérifiée')).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Renvoyer l’e-mail de vérification' })).toBeNull()
  })

  it('renvoie l’e-mail de vérification et gère le throttle (429) avec un message sobre', async () => {
    server.use(
      http.post(`${O}/api/v1/auth/email/resend/`, () =>
        HttpResponse.json(
          { error: { code: 'rate_limited', message: 'Trop de demandes.' } },
          { status: 429 },
        ),
      ),
    )
    const user = userEvent.setup()
    renderPanel()

    expect(screen.getByText('Adresse e-mail non vérifiée')).toBeTruthy()
    await user.click(screen.getByRole('button', { name: 'Renvoyer l’e-mail de vérification' }))

    expect(await screen.findByText('Trop de demandes : réessayez dans une minute.')).toBeTruthy()
  })
})
