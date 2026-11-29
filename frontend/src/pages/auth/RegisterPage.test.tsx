import { http, HttpResponse } from 'msw'
import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'

import type { components } from '@/api/schema'
import { TEST_API_ORIGIN } from '@/test/api-origin'
import { renderWithProviders } from '@/test/render'
import { server } from '@/test/server'

vi.stubEnv('VITE_API_BASE_URL', TEST_API_ORIGIN)

const { RegisterPage } = await import('@/pages/auth/RegisterPage')

const O = TEST_API_ORIGIN

type Schemas = components['schemas']

/** Réponse d'inscription typée contre le schéma généré (profil aplati + paire de jetons). */
function registerResponse(
  overrides?: Partial<Schemas['RegisterResponse']>,
): Schemas['RegisterResponse'] {
  return {
    id: '22222222-2222-4222-8222-222222222222',
    email: 'alice@exemple.fr',
    first_name: 'Alice',
    last_name: 'Martin',
    is_active: true,
    date_joined: '2026-11-15T00:00:00Z',
    email_verified_at: null,
    photo: null,
    access: 'mock-access-token',
    refresh: 'mock-refresh-token',
    ...overrides,
  }
}

function renderPage() {
  return renderWithProviders([{ path: '/register', element: <RegisterPage /> }], {
    initialEntries: ['/register'],
  })
}

async function fillAndSubmit(user: ReturnType<typeof userEvent.setup>) {
  await user.type(screen.getByLabelText('Prénom'), 'Alice')
  await user.type(screen.getByLabelText('Nom'), 'Martin')
  await user.type(screen.getByLabelText('Adresse e-mail'), 'alice@exemple.fr')
  await user.type(screen.getByLabelText('Mot de passe'), 'Un-mot-de-passe-long-123')
  await user.click(screen.getByRole('button', { name: 'Créer mon compte' }))
}

describe('page d’inscription', () => {
  it('affiche l’état « vérifiez votre boîte mail » après une inscription réussie', async () => {
    server.use(
      http.post(`${O}/api/v1/auth/register/`, () =>
        HttpResponse.json(registerResponse(), { status: 201 }),
      ),
    )
    const user = userEvent.setup()
    renderPage()

    await fillAndSubmit(user)

    expect(await screen.findByText('Vérifiez votre boîte mail')).toBeTruthy()
    expect(
      screen.getByText(/Un e-mail de vérification a été envoyé à alice@exemple\.fr/),
    ).toBeTruthy()
  })

  it('rattache l’erreur « e-mail déjà utilisé » au champ e-mail', async () => {
    server.use(
      http.post(`${O}/api/v1/auth/register/`, () =>
        HttpResponse.json(
          {
            error: {
              code: 'validation_error',
              message: 'Données invalides.',
              details: { email: ['Cet e-mail est déjà utilisé.'] },
            },
          },
          { status: 400 },
        ),
      ),
    )
    const user = userEvent.setup()
    renderPage()

    await fillAndSubmit(user)

    expect(await screen.findByText('Cet e-mail est déjà utilisé.')).toBeTruthy()
  })

  it('rattache la politique mot de passe au champ mot de passe', async () => {
    server.use(
      http.post(`${O}/api/v1/auth/register/`, () =>
        HttpResponse.json(
          {
            error: {
              code: 'validation_error',
              message: 'Données invalides.',
              details: { password: ['Le mot de passe doit contenir au moins 10 caractères.'] },
            },
          },
          { status: 400 },
        ),
      ),
    )
    const user = userEvent.setup()
    renderPage()

    await fillAndSubmit(user)

    expect(
      await screen.findByText('Le mot de passe doit contenir au moins 10 caractères.'),
    ).toBeTruthy()
  })

  it('gère le throttle du renvoi (429) avec un message sobre', async () => {
    server.use(
      http.post(`${O}/api/v1/auth/register/`, () =>
        HttpResponse.json(registerResponse(), { status: 201 }),
      ),
      http.post(`${O}/api/v1/auth/email/resend/`, () =>
        HttpResponse.json(
          { error: { code: 'rate_limited', message: 'Trop de demandes.' } },
          { status: 429 },
        ),
      ),
    )
    const user = userEvent.setup()
    renderPage()

    await fillAndSubmit(user)
    await screen.findByText('Vérifiez votre boîte mail')

    await user.click(screen.getByRole('button', { name: 'Renvoyer l’e-mail' }))

    expect(await screen.findByText('Trop de demandes : réessayez dans une minute.')).toBeTruthy()
  })

  it('désactive le bouton pendant la création du compte (anti double-envoi)', async () => {
    let resolveRegister: ((v: Response) => void) | undefined
    server.use(
      http.post(`${O}/api/v1/auth/register/`, async () => {
        await new Promise<Response>((r) => {
          resolveRegister = r
        })
        return HttpResponse.json(registerResponse(), { status: 201 })
      }),
    )
    const user = userEvent.setup()
    renderPage()

    await user.type(screen.getByLabelText('Prénom'), 'Alice')
    await user.type(screen.getByLabelText('Adresse e-mail'), 'alice@exemple.fr')
    await user.type(screen.getByLabelText('Mot de passe'), 'Un-mot-de-passe-long-123')
    await user.click(screen.getByRole('button', { name: 'Créer mon compte' }))

    const button = await screen.findByRole('button', { name: 'Création du compte…' })
    expect(button).toBeDisabled()
    resolveRegister?.(HttpResponse.json(registerResponse(), { status: 201 }))
    await waitFor(() =>
      expect(screen.queryByRole('button', { name: 'Création du compte…' })).toBeNull(),
    )
  })
})
