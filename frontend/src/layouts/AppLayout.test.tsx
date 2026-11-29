import { http, HttpResponse } from 'msw'
import { screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'

import { TEST_API_ORIGIN } from '@/test/api-origin'
import { renderWithProviders } from '@/test/render'
import { server } from '@/test/server'
import type { SessionUser } from '@/features/authentication/useAuth'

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

vi.stubEnv('VITE_API_BASE_URL', TEST_API_ORIGIN)

const { AppLayout } = await import('@/layouts/AppLayout')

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

function renderLayout(overrides: Partial<typeof state> = {}) {
  Object.assign(state, { user: USER, isEmailVerified: false }, overrides)
  return renderWithProviders(
    [
      {
        path: '/app',
        element: <AppLayout />,
        children: [{ index: true, element: <div>CONTENU-ROUTE</div> }],
      },
    ],
    { initialEntries: ['/app'] },
  )
}

describe('coque d’application (AppLayout)', () => {
  it('n’affiche que les entrées de navigation dont la route existe', async () => {
    // Sans profil coach : l'entrée « Coach » est masquée (F16).
    server.use(
      http.get(`${TEST_API_ORIGIN}/api/v1/coaches/me/`, () =>
        HttpResponse.json({ error: { code: 'not_found', message: 'Not found.' } }, { status: 404 }),
      ),
    )
    renderLayout()

    expect(await screen.findByRole('link', { name: 'Tableau de bord' })).toBeTruthy()
    // F07 : la section « Sportifs » a une page (hub `/app/athletes`).
    expect(screen.getByRole('link', { name: 'Sportifs' })).toBeTruthy()
    // F08 : capteurs, exercices et entraînements ont leur page.
    expect(screen.getByRole('link', { name: 'Appareils' })).toBeTruthy()
    expect(screen.getByRole('link', { name: 'Exercices' })).toBeTruthy()
    expect(screen.getByRole('link', { name: 'Entraînements' })).toBeTruthy()
    // F09 : les placements ont leur page.
    expect(screen.getByRole('link', { name: 'Placements' })).toBeTruthy()
    // F10 : les séances ont leur page (liste + détail).
    expect(screen.getByRole('link', { name: 'Séances' })).toBeTruthy()
    // F14 : les comparaisons ont leur page (comparer / progression / équilibre).
    expect(screen.getByRole('link', { name: 'Comparaisons' })).toBeTruthy()
    // F16 : les raccourcis de rapports ont leur page.
    expect(screen.getByRole('link', { name: 'Rapports' })).toBeTruthy()
    // F16 : l'entrée « Coach » est réservée au rôle coach.
    expect(screen.queryByRole('link', { name: 'Coach' })).toBeNull()
  })

  it('affiche l’entrée « Coach » quand le profil coach est activé (F16)', async () => {
    server.use(
      http.get(`${TEST_API_ORIGIN}/api/v1/coaches/me/`, () =>
        HttpResponse.json({ id: 'f0000000-0000-4000-8000-f00000000001' }),
      ),
    )
    renderLayout()

    expect(await screen.findByRole('link', { name: 'Coach' })).toBeTruthy()
  })

  it('replie puis déplie la barre latérale (préférence persistée)', async () => {
    const user = userEvent.setup()
    renderLayout()

    await user.click(screen.getByRole('button', { name: 'Réduire la barre latérale' }))
    expect(await screen.findByRole('button', { name: 'Déplier la barre latérale' })).toBeTruthy()

    await user.click(screen.getByRole('button', { name: 'Déplier la barre latérale' }))
    expect(await screen.findByRole('button', { name: 'Réduire la barre latérale' })).toBeTruthy()
  })

  it('affiche le bandeau « e-mail non vérifié » quand l’adresse n’est pas confirmée', () => {
    renderLayout({ isEmailVerified: false })

    const banner = screen.getByRole('status')
    expect(banner).toHaveTextContent('Adresse e-mail non vérifiée')
    expect(banner).toHaveTextContent('Le partage et l’export des données restent indisponibles')
  })

  it('masque le bandeau quand l’e-mail est vérifié', () => {
    renderLayout({ isEmailVerified: true })

    expect(screen.queryByRole('status')).toBeNull()
  })

  it('affiche le lien d’attribution RepDB requis par la licence (F08)', () => {
    renderLayout()

    const link = screen.getByRole('link', { name: 'Exercise data by RepDB (repdb.co)' })
    expect(link).toHaveAttribute('href', 'https://repdb.co')
    expect(link).toHaveAttribute('rel', 'noopener noreferrer')
    expect(link).toHaveAttribute('target', '_blank')
  })

  it('rend le contenu de la route dans <main> avec la topbar (menu du compte)', () => {
    renderLayout()

    expect(screen.getByRole('main')).toContainElement(screen.getByText('CONTENU-ROUTE'))
    // Le libellé accessible du menu est le nom de l'utilisateur (pas d'aria-label).
    expect(screen.getByRole('button', { name: /Coach Démo/ })).toBeTruthy()
  })
})
