import { screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { useSessionStore, type SessionUser } from '@/features/authentication/sessionStore'
import { renderWithProviders } from '@/test/render'

vi.stubEnv('VITE_API_BASE_URL', 'http://localhost:8000')

const { UserMenu } = await import('./UserMenu')

const USER: SessionUser = {
  id: '11111111-1111-4111-8111-111111111111',
  email: 'simple@example.com',
  first_name: 'Simple',
  last_name: 'Utilisateur',
  is_active: true,
  date_joined: '2026-01-01T00:00:00Z',
  email_verified_at: '2026-01-02T00:00:00Z',
  photo: null,
}

function renderMenu() {
  return renderWithProviders(
    [
      { path: '/', element: <UserMenu /> },
      { path: '/app/account', element: <div>ESPACE-UTILISATEUR</div> },
    ],
    { initialEntries: ['/'] },
  )
}

describe('Menu du compte (UserMenu)', () => {
  beforeEach(() => {
    useSessionStore.setState({ accessToken: 'test-access-token', user: USER })
  })

  it('ouvre un lien « Espace utilisateur » vers /app/account depuis le menu', async () => {
    const user = userEvent.setup()
    renderMenu()

    await user.click(screen.getByRole('button', { name: /Simple Utilisateur/ }))
    const item = await screen.findByRole('menuitem', { name: 'Espace utilisateur' })
    await user.click(item)

    expect(await screen.findByText('ESPACE-UTILISATEUR')).toBeTruthy()
  })

  it('n’offre pas d’entrée « Sportifs » ni « Paramètres » dans le menu', async () => {
    const user = userEvent.setup()
    renderMenu()

    await user.click(screen.getByRole('button', { name: /Simple Utilisateur/ }))

    expect(screen.queryByRole('menuitem', { name: 'Sportifs' })).toBeNull()
    expect(screen.queryByRole('menuitem', { name: 'Paramètres' })).toBeNull()
  })

  it('n’offre pas de choix de langue (il vit dans « Préférences », F25)', async () => {
    const user = userEvent.setup()
    renderMenu()

    await user.click(screen.getByRole('button', { name: /Simple Utilisateur/ }))

    // Le registre LANGUAGES ne doit plus être listé dans le menu utilisateur :
    // la langue se choisit dans l'espace utilisateur → « Préférences ».
    expect(screen.queryByRole('menuitemradio', { name: /Français/ })).toBeNull()
    expect(screen.queryByRole('menuitemradio', { name: /Español/ })).toBeNull()
    expect(screen.queryByRole('menuitemradio', { name: /العربية/ })).toBeNull()
  })
})
