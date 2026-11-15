import { http, HttpResponse } from 'msw'
import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'

import { TEST_API_ORIGIN } from '@/test/api-origin'
import { renderWithProviders } from '@/test/render'
import { server } from '@/test/server'

vi.stubEnv('VITE_API_BASE_URL', TEST_API_ORIGIN)

/**
 * Simulation d’échec réseau : openapi-fetch capture `globalThis.fetch` à la
 * création du client, on l’enveloppe donc AVANT l’import de l’app. Le wrapper
 * délègue tout au fetch MSW sauf le login quand `network.down` est actif.
 */
const network = vi.hoisted(() => ({ down: false }))

const mswFetch = globalThis.fetch.bind(globalThis)
globalThis.fetch = ((input: RequestInfo | URL, init?: RequestInit) => {
  const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
  if (network.down && url.includes('/api/v1/auth/login/')) {
    return Promise.reject(new TypeError('Failed to fetch'))
  }
  return mswFetch(input, init)
}) as typeof fetch

const { LoginPage } = await import('@/pages/auth/LoginPage')

const O = TEST_API_ORIGIN

const USER = {
  id: '11111111-1111-4111-8111-111111111111',
  email: 'athlete@demo.local',
  first_name: 'Alice',
  last_name: 'Martin',
  is_active: true,
  date_joined: '2026-01-01T00:00:00Z',
  email_verified_at: '2026-01-01T00:00:00Z',
} as const

function renderPage(entry = '/login') {
  return renderWithProviders(
    [
      { path: '/login', element: <LoginPage /> },
      { path: '/register', element: <div>REGISTER</div> },
      { path: '/forgot-password', element: <div>FORGOT</div> },
      { path: '/app', element: <div>APP-DASHBOARD</div> },
    ],
    { initialEntries: [entry] },
  )
}

async function fillAndSubmit(user: ReturnType<typeof userEvent.setup>) {
  await user.type(screen.getByLabelText('Adresse e-mail'), 'athlete@demo.local')
  await user.type(screen.getByLabelText('Mot de passe'), 'Demo-Sportif-2026')
  await user.click(screen.getByRole('button', { name: 'Se connecter' }))
}

describe('page de connexion', () => {
  it('connecte et redirige vers /app sur succès', async () => {
    server.use(
      http.post(`${O}/api/v1/auth/login/`, () =>
        HttpResponse.json({ access: 'access-jwt', refresh: 'refresh-jwt' }),
      ),
      http.get(`${O}/api/v1/users/me/`, () => HttpResponse.json(USER)),
    )
    const user = userEvent.setup()
    renderPage()

    await fillAndSubmit(user)

    expect(await screen.findByText('APP-DASHBOARD')).toBeTruthy()
  })

  it('affiche un bandeau d’identifiants incorrects sur 401', async () => {
    server.use(
      http.post(`${O}/api/v1/auth/login/`, () =>
        HttpResponse.json(
          { error: { code: 'authentication_required', message: 'Crédentials invalides.' } },
          { status: 401 },
        ),
      ),
    )
    const user = userEvent.setup()
    renderPage()

    await fillAndSubmit(user)

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Adresse e-mail ou mot de passe incorrect',
    )
  })

  it('rattache les erreurs de champs du backend aux champs', async () => {
    server.use(
      http.post(`${O}/api/v1/auth/login/`, () =>
        HttpResponse.json(
          {
            error: {
              code: 'validation_error',
              message: 'Données invalides.',
              details: { email: ['Adresse e-mail invalide.'] },
            },
          },
          { status: 400 },
        ),
      ),
    )
    const user = userEvent.setup()
    renderPage()

    await fillAndSubmit(user)

    // L’erreur de champ est affichée sous le champ e-mail.
    expect(await screen.findByText('Adresse e-mail invalide.')).toBeTruthy()
  })

  it('affiche un message réseau quand le serveur est injoignable', async () => {
    network.down = true
    try {
      const user = userEvent.setup()
      renderPage()

      await fillAndSubmit(user)

      expect(await screen.findByRole('alert')).toHaveTextContent(
        'Impossible de contacter le serveur',
      )
    } finally {
      network.down = false
    }
  })

  it('désactive le bouton pendant l’envoi (anti double-envoi)', async () => {
    let resolveLogin: ((v: Response) => void) | undefined
    server.use(
      http.post(`${O}/api/v1/auth/login/`, async () => {
        await new Promise<Response>((r) => {
          resolveLogin = r
        })
        return HttpResponse.json({ access: 'a', refresh: 'r' })
      }),
      http.get(`${O}/api/v1/users/me/`, () => HttpResponse.json(USER)),
    )
    const user = userEvent.setup()
    renderPage()

    await user.type(screen.getByLabelText('Adresse e-mail'), 'athlete@demo.local')
    await user.type(screen.getByLabelText('Mot de passe'), 'Demo-Sportif-2026')
    await user.click(screen.getByRole('button', { name: 'Se connecter' }))

    // Pendant l’envoi : bouton désactivé, libellé en cours.
    const button = await screen.findByRole('button', { name: 'Connexion en cours…' })
    expect(button).toBeDisabled()

    resolveLogin?.(HttpResponse.json({ access: 'a', refresh: 'r' }))
    await waitFor(() =>
      expect(screen.queryByRole('button', { name: 'Connexion en cours…' })).toBeNull(),
    )
  })
})
