import { http, HttpResponse } from 'msw'
import { screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'

import { TEST_API_ORIGIN } from '@/test/api-origin'
import { renderWithProviders } from '@/test/render'
import { server } from '@/test/server'

vi.stubEnv('VITE_API_BASE_URL', TEST_API_ORIGIN)

const { VerifyEmailPage } = await import('@/pages/auth/VerifyEmailPage')

const O = TEST_API_ORIGIN

function renderAt(entry: string) {
  return renderWithProviders([{ path: '/verify-email', element: <VerifyEmailPage /> }], {
    initialEntries: [entry],
  })
}

describe('page de vérification d’adresse e-mail', () => {
  it('vérifie automatiquement au montage et affiche le succès', async () => {
    server.use(
      http.post(`${O}/api/v1/auth/email/verify/`, () => HttpResponse.json({ detail: 'ok' })),
    )

    renderAt('/verify-email?token=jeton-signé')

    expect(await screen.findByText('E-mail vérifié')).toBeTruthy()
    expect(screen.getByText(/Votre adresse est confirmée/)).toBeTruthy()
    expect(screen.getByRole('link', { name: 'Se connecter' })).toBeTruthy()
  })

  it('n’appelle l’API qu’une seule fois (protection StrictMode)', async () => {
    let calls = 0
    server.use(
      http.post(`${O}/api/v1/auth/email/verify/`, () => {
        calls += 1
        return HttpResponse.json({ detail: 'ok' })
      }),
    )

    renderAt('/verify-email?token=jeton-signé')
    await screen.findByText('E-mail vérifié')

    expect(calls).toBe(1)
  })

  it('signale un jeton invalide (invalid_verification_token)', async () => {
    server.use(
      http.post(`${O}/api/v1/auth/email/verify/`, () =>
        HttpResponse.json(
          { error: { code: 'invalid_verification_token', message: 'Jeton invalide.' } },
          { status: 400 },
        ),
      ),
    )

    renderAt('/verify-email?token=jeton-expiré')

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Ce lien de vérification est invalide ou a expiré',
    )
  })

  it('affiche le message réseau sur échec inattendu (500)', async () => {
    server.use(
      http.post(`${O}/api/v1/auth/email/verify/`, () =>
        HttpResponse.json({ error: { code: 'server_error', message: 'boom' } }, { status: 500 }),
      ),
    )

    renderAt('/verify-email?token=jeton')

    expect(await screen.findByRole('alert')).toHaveTextContent('Impossible de contacter le serveur')
  })

  it('signale un lien incomplet sans appel API quand le token manque', async () => {
    renderAt('/verify-email')

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Ce lien de vérification est invalide ou a expiré',
    )
  })
})
