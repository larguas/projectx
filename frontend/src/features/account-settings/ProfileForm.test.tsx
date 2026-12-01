import { http, HttpResponse } from 'msw'
import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { TEST_API_ORIGIN } from '@/test/api-origin'
import { renderWithProviders } from '@/test/render'
import { server } from '@/test/server'
import { useSessionStore, type SessionUser } from '@/features/authentication/sessionStore'

vi.stubEnv('VITE_API_BASE_URL', TEST_API_ORIGIN)

/** État simulé de `useAuth`, partagé avec le mock hoisté. */
const state = vi.hoisted(() => ({ user: null as SessionUser | null }))

vi.mock('@/features/authentication/useAuth', () => ({
  useAuth: () => ({
    status: 'authenticated' as const,
    user: state.user,
    isEmailVerified: false,
    login: vi.fn(),
    register: vi.fn(),
    logout: vi.fn(),
  }),
}))

const { ProfileForm } = await import('@/features/account-settings/ProfileForm')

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
  locale: 'fr',
  timezone: 'Europe/Paris',
}

function renderForm(overrides: Partial<SessionUser> = {}) {
  state.user = { ...USER, ...overrides }
  return renderWithProviders([{ path: '/app/account/profile', element: <ProfileForm /> }], {
    initialEntries: ['/app/account/profile'],
  })
}

describe('formulaire du profil (F06)', () => {
  beforeEach(() => {
    useSessionStore.getState().setUser(null)
  })

  it('pré-remplit les champs depuis le profil de la session', () => {
    renderForm()

    expect(screen.getByLabelText('Prénom')).toHaveValue('Coach')
    expect(screen.getByLabelText('Nom')).toHaveValue('Démo')
    // Les selects affichent la valeur courante (langue du profil, fuseau IANA).
    expect(screen.getByRole('combobox', { name: 'Langue' })).toHaveTextContent('Français')
    expect(screen.getByRole('combobox', { name: 'Fuseau horaire' })).toHaveTextContent(
      'Europe/Paris',
    )
  })

  it('enregistre le profil et synchronise immédiatement le store de session (menu utilisateur)', async () => {
    let sentBody: unknown
    server.use(
      http.patch(`${O}/api/v1/users/me/`, async ({ request }) => {
        sentBody = await request.json()
        return HttpResponse.json({ ...USER, first_name: 'Nouvel' })
      }),
    )
    const user = userEvent.setup()
    renderForm()

    await user.clear(screen.getByLabelText('Prénom'))
    await user.type(screen.getByLabelText('Prénom'), ' Nouvel ')
    await user.click(screen.getByRole('button', { name: 'Enregistrer' }))

    // Attente de la fin de l'appel (le store est synchronisé par `updateProfile`).
    await waitFor(() => expect(useSessionStore.getState().user?.first_name).toBe('Nouvel'))
    // Envoi trimmé, valeurs complètes (le PATCH est partiel mais le formulaire envoie tout).
    expect(sentBody).toEqual({
      first_name: 'Nouvel',
      last_name: 'Démo',
      locale: 'fr',
      timezone: 'Europe/Paris',
    })
    // Le menu utilisateur reflète le nouveau nom sans rechargement.
    expect(useSessionStore.getState().user?.first_name).toBe('Nouvel')
  })

  it('rattache l’erreur de champ du backend (fuseau IANA inconnu) au fuseau', async () => {
    server.use(
      http.patch(`${O}/api/v1/users/me/`, () =>
        HttpResponse.json(
          {
            error: {
              code: 'validation_error',
              message: 'Données invalides.',
              details: { timezone: ['Fuseau inconnu (IANA).'] },
            },
          },
          { status: 400 },
        ),
      ),
    )
    const user = userEvent.setup()
    renderForm()

    await user.clear(screen.getByLabelText('Prénom'))
    await user.type(screen.getByLabelText('Prénom'), 'Nouvel')
    await user.click(screen.getByRole('button', { name: 'Enregistrer' }))

    expect(await screen.findByText('Fuseau inconnu (IANA).')).toBeTruthy()
  })
})
