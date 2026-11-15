import { http, HttpResponse } from 'msw'
import { screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'

import { TEST_API_ORIGIN } from '@/test/api-origin'
import { renderWithProviders } from '@/test/render'
import { server } from '@/test/server'

vi.stubEnv('VITE_API_BASE_URL', TEST_API_ORIGIN)

const { ForgotPasswordPage } = await import('@/pages/auth/ForgotPasswordPage')

const O = TEST_API_ORIGIN

function renderPage() {
  return renderWithProviders([{ path: '/forgot-password', element: <ForgotPasswordPage /> }], {
    initialEntries: ['/forgot-password'],
  })
}

describe('page « mot de passe oublié »', () => {
  it('affiche un seul état de succès (compte existant ou non)', async () => {
    // La réponse est volontairement identique que le compte existe ou non.
    server.use(
      http.post(`${O}/api/v1/auth/password/forgot/`, () => HttpResponse.json({ detail: 'ok' })),
    )
    const user = userEvent.setup()
    renderPage()

    await user.type(screen.getByLabelText('Adresse e-mail'), 'athlete@demo.local')
    await user.click(screen.getByRole('button', { name: 'Envoyer le lien' }))

    expect(await screen.findByText('Vérifiez votre boîte mail')).toBeTruthy()
    expect(
      screen.getByText(/Si un compte existe pour athlete@demo\.local, un lien de réinitialisation/),
    ).toBeTruthy()
  })

  it('rattache l’erreur du backend au champ e-mail (400)', async () => {
    server.use(
      http.post(`${O}/api/v1/auth/password/forgot/`, () =>
        HttpResponse.json(
          {
            error: {
              code: 'validation_error',
              message: 'Données invalides.',
              details: { email: ['Cet e-mail n’est pas au format attendu.'] },
            },
          },
          { status: 400 },
        ),
      ),
    )
    const user = userEvent.setup()
    renderPage()

    // E-mail bien formé : passe le schéma Zod et atteint l'API.
    await user.type(screen.getByLabelText('Adresse e-mail'), 'athlete@demo.local')
    await user.click(screen.getByRole('button', { name: 'Envoyer le lien' }))

    expect(await screen.findByText('Cet e-mail n’est pas au format attendu.')).toBeTruthy()
  })

  it('affiche un message serveur sur erreur inattendue (500)', async () => {
    server.use(
      http.post(`${O}/api/v1/auth/password/forgot/`, () =>
        HttpResponse.json({ error: { code: 'server_error', message: 'boom' } }, { status: 500 }),
      ),
    )
    const user = userEvent.setup()
    renderPage()

    await user.type(screen.getByLabelText('Adresse e-mail'), 'athlete@demo.local')
    await user.click(screen.getByRole('button', { name: 'Envoyer le lien' }))

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Une erreur est survenue côté serveur',
    )
  })
})
