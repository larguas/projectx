import { http, HttpResponse } from 'msw'
import { screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useLocation } from 'react-router'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { TEST_API_ORIGIN } from '@/test/api-origin'
import { renderWithProviders } from '@/test/render'
import { server } from '@/test/server'
import { RequireAuth } from '@/features/authentication/RequireAuth'

vi.stubEnv('VITE_API_BASE_URL', TEST_API_ORIGIN)

/** État simulé de `useAuth`, partagé avec le mock hoisté. */
const state = vi.hoisted(() => ({
  status: 'authenticated' as 'restoring' | 'authenticated' | 'anonymous',
}))

vi.mock('@/features/authentication/useAuth', () => ({
  useAuth: () => ({
    status: state.status,
    user: null,
    isEmailVerified: false,
    login: vi.fn(),
    register: vi.fn(),
    logout: vi.fn(),
  }),
}))

const { ActivationPanel } = await import('@/features/activation/ActivationPanel')

const O = TEST_API_ORIGIN

function renderAt(entry = '/activate?code=abcd-efgh') {
  state.status = 'authenticated'
  return renderWithProviders([{ path: '/activate', element: <ActivationPanel /> }], {
    initialEntries: [entry],
  })
}

async function confirmInDialog(
  user: ReturnType<typeof userEvent.setup>,
  action: 'Autoriser' | 'Refuser',
) {
  const dialog = await screen.findByRole('dialog')
  await user.click(within(dialog).getByRole('button', { name: action }))
}

describe('activation du module PC (F06)', () => {
  beforeEach(() => {
    state.status = 'authenticated'
  })

  it('pré-remplit le code depuis l’URL (?code=…) en majuscules', () => {
    renderAt('/activate?code=abcd-efgh')

    expect(screen.getByLabelText('Code d’activation')).toHaveValue('ABCD-EFGH')
  })

  it('normalise la saisie (majuscules, espaces supprimés)', async () => {
    const user = userEvent.setup()
    renderAt('/activate')

    await user.type(screen.getByLabelText('Code d’activation'), 'xy z')
    expect(screen.getByLabelText('Code d’activation')).toHaveValue('XYZ')
  })

  it('autorise après confirmation : POST approve, puis état de succès', async () => {
    let body: unknown
    server.use(
      http.post(`${O}/api/v1/auth/device/approve/`, async ({ request }) => {
        body = await request.json()
        return HttpResponse.json({ status: 'approved' })
      }),
    )
    const user = userEvent.setup()
    renderAt()

    // Le bouton « Autoriser » ouvre la confirmation (le code y est rappelé).
    await user.click(screen.getByRole('button', { name: 'Autoriser' }))
    const dialog = await screen.findByRole('dialog')
    expect(within(dialog).getByText('ABCD-EFGH')).toBeTruthy()

    await user.click(within(dialog).getByRole('button', { name: 'Autoriser' }))

    expect(body).toEqual({ user_code: 'ABCD-EFGH', approve: true })
    expect(await screen.findByText('Application autorisée')).toBeTruthy()

    // « Réessayer avec un autre code » remet le formulaire à zéro.
    await user.click(screen.getByRole('button', { name: 'Réessayer avec un autre code' }))
    expect(screen.getByLabelText('Code d’activation')).toHaveValue('')
  })

  it('refuse après confirmation (approve: false) et affiche l’état de refus', async () => {
    let body: unknown
    server.use(
      http.post(`${O}/api/v1/auth/device/approve/`, async ({ request }) => {
        body = await request.json()
        return HttpResponse.json({ status: 'denied' })
      }),
    )
    const user = userEvent.setup()
    renderAt()

    await user.click(screen.getByRole('button', { name: 'Refuser' }))
    await confirmInDialog(user, 'Refuser')

    expect(body).toEqual({ user_code: 'ABCD-EFGH', approve: false })
    expect(await screen.findByText('Demande refusée')).toBeTruthy()
  })

  it('traduit un code expiré (400 expired_token) en message dédié', async () => {
    server.use(
      http.post(`${O}/api/v1/auth/device/approve/`, () =>
        HttpResponse.json(
          { error: { code: 'expired_token', message: 'Token expiré.' } },
          { status: 400 },
        ),
      ),
    )
    const user = userEvent.setup()
    renderAt()

    await user.click(screen.getByRole('button', { name: 'Autoriser' }))
    await confirmInDialog(user, 'Autoriser')

    expect(
      await screen.findByText(
        'Ce code a expiré. Demandez un nouveau code dans l’application, puis réessayez.',
      ),
    ).toBeTruthy()
  })

  it('traduit une demande déjà traitée (409 conflict) en message dédié', async () => {
    server.use(
      http.post(`${O}/api/v1/auth/device/approve/`, () =>
        HttpResponse.json(
          { error: { code: 'conflict', message: 'Déjà traité.' } },
          { status: 409 },
        ),
      ),
    )
    const user = userEvent.setup()
    renderAt()

    await user.click(screen.getByRole('button', { name: 'Autoriser' }))
    await confirmInDialog(user, 'Autoriser')

    expect(await screen.findByText('Cette demande a déjà été traitée.')).toBeTruthy()
  })

  it('traduit un 401 (session expirée) en message dédié, pas « code invalide »', async () => {
    server.use(
      http.post(`${O}/api/v1/auth/device/approve/`, () =>
        HttpResponse.json(
          { error: { code: 'invalid_token', message: 'Jeton invalide.' } },
          { status: 401 },
        ),
      ),
    )
    const user = userEvent.setup()
    renderAt()

    await user.click(screen.getByRole('button', { name: 'Autoriser' }))
    await confirmInDialog(user, 'Autoriser')

    expect(
      await screen.findByText('Votre session a expiré. Reconnectez-vous puis réessayez.'),
    ).toBeTruthy()
  })

  it('redirige l’anonyme vers la connexion en conservant le code dans next', () => {
    state.status = 'anonymous'
    const probe = vi.fn()
    function LoginProbe() {
      const location = useLocation()
      probe(location.search)
      return <div>Login probe {location.search}</div>
    }

    renderWithProviders(
      [
        { path: '/login', element: <LoginProbe /> },
        {
          path: '/activate',
          element: (
            <RequireAuth>
              <ActivationPanel />
            </RequireAuth>
          ),
        },
      ],
      { initialEntries: ['/activate?code=ABCD-EFGH'] },
    )

    expect(screen.getByText('Login probe ?next=%2Factivate%3Fcode%3DABCD-EFGH')).toBeTruthy()
  })
})
