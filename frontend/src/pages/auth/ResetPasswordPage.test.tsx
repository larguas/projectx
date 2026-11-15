import { http, HttpResponse } from 'msw'
import { screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'

import { TEST_API_ORIGIN } from '@/test/api-origin'
import { renderWithProviders } from '@/test/render'
import { server } from '@/test/server'

vi.stubEnv('VITE_API_BASE_URL', TEST_API_ORIGIN)

const { ResetPasswordPage } = await import('@/pages/auth/ResetPasswordPage')

const O = TEST_API_ORIGIN

function renderAt(entry: string) {
  return renderWithProviders([{ path: '/reset-password', element: <ResetPasswordPage /> }], {
    initialEntries: [entry],
  })
}

async function fillAndSubmit(user: ReturnType<typeof userEvent.setup>) {
  await user.type(screen.getByLabelText('Nouveau mot de passe'), 'Nouveau-mot-de-passe-1')
  await user.type(screen.getByLabelText('Confirmer le mot de passe'), 'Nouveau-mot-de-passe-1')
  await user.click(screen.getByRole('button', { name: 'Enregistrer le mot de passe' }))
}

describe('page de réinitialisation du mot de passe', () => {
  it('signale un lien invalide sans appel API quand uid ou token manque', async () => {
    renderAt('/reset-password?uid=seul-uid')

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Ce lien de réinitialisation est invalide ou a expiré',
    )
  })

  it('affiche le formulaire quand uid et token sont présents', () => {
    renderAt('/reset-password?uid=abc&token=tok')

    expect(screen.getByLabelText('Nouveau mot de passe')).toBeTruthy()
    expect(screen.getByLabelText('Confirmer le mot de passe')).toBeTruthy()
  })

  it('signale un jeton rejeté par le backend (invalid_reset_token)', async () => {
    server.use(
      http.post(`${O}/api/v1/auth/password/reset/`, () =>
        HttpResponse.json(
          { error: { code: 'invalid_reset_token', message: 'Jeton invalide.' } },
          { status: 400 },
        ),
      ),
    )
    const user = userEvent.setup()
    renderAt('/reset-password?uid=abc&token=tok')

    await fillAndSubmit(user)

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Ce lien de réinitialisation est invalide ou a expiré',
    )
  })

  it('rattache la politique mot de passe au champ (400)', async () => {
    server.use(
      http.post(`${O}/api/v1/auth/password/reset/`, () =>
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
    renderAt('/reset-password?uid=abc&token=tok')

    await fillAndSubmit(user)

    expect(
      await screen.findByText('Le mot de passe doit contenir au moins 10 caractères.'),
    ).toBeTruthy()
  })

  it('affiche le succès et un lien vers la connexion', async () => {
    server.use(
      http.post(`${O}/api/v1/auth/password/reset/`, () => HttpResponse.json({ detail: 'ok' })),
    )
    const user = userEvent.setup()
    renderAt('/reset-password?uid=abc&token=tok')

    await fillAndSubmit(user)

    expect(await screen.findByText('Mot de passe mis à jour')).toBeTruthy()
    expect(screen.getByRole('link', { name: 'Se connecter' })).toBeTruthy()
  })

  it('refuse un mot de passe non confirmé (validation client)', async () => {
    const user = userEvent.setup()
    renderAt('/reset-password?uid=abc&token=tok')

    await user.type(screen.getByLabelText('Nouveau mot de passe'), 'Nouveau-mot-de-passe-1')
    await user.type(screen.getByLabelText('Confirmer le mot de passe'), 'Autre-chose-2')
    await user.click(screen.getByRole('button', { name: 'Enregistrer le mot de passe' }))

    expect(await screen.findByText('Les deux mots de passe ne correspondent pas.')).toBeTruthy()
  })
})
