import { screen } from '@testing-library/react'
import { useLocation } from 'react-router'
import { describe, expect, it, vi } from 'vitest'

import { renderWithProviders } from '@/test/render'

import { RedirectIfAuth } from './RedirectIfAuth'
import { RequireAuth } from './RequireAuth'

/** État simulé de `useAuth`, partagé avec le mock hoisté. */
const state = vi.hoisted(() => ({
  status: 'anonymous' as 'restoring' | 'authenticated' | 'anonymous',
}))

vi.mock('./useAuth', () => ({
  useAuth: () => ({
    status: state.status,
    user: null,
    isEmailVerified: false,
    login: vi.fn(),
    register: vi.fn(),
    logout: vi.fn(),
  }),
}))

/** Affiche la requête courante : permet d'inspecter `?next=…` après redirection. */
function LoginProbe() {
  const location = useLocation()
  return <div>Login probe {location.search}</div>
}

function renderAt(path: string, status: 'restoring' | 'authenticated' | 'anonymous') {
  state.status = status
  return renderWithProviders(
    [
      { path: '/login', element: <LoginProbe /> },
      { path: '/app', element: <div>APP</div> },
      {
        path: '/protected',
        element: (
          <RequireAuth>
            <div>PROTECTED-CONTENT</div>
          </RequireAuth>
        ),
      },
      {
        path: '/public-auth',
        element: (
          <RedirectIfAuth>
            <div>PUBLIC-AUTH-CONTENT</div>
          </RedirectIfAuth>
        ),
      },
    ],
    { initialEntries: [path] },
  )
}

describe('RequireAuth', () => {
  it('laisse passer un utilisateur authentifié', () => {
    renderAt('/protected', 'authenticated')
    expect(screen.getByText('PROTECTED-CONTENT')).toBeTruthy()
  })

  it('redirige l’anonyme vers /login avec la destination validée dans next', () => {
    renderAt('/protected?side=left', 'anonymous')
    // safeNext conserve chemin + requête ; loginUrlWithNext encode.
    expect(screen.getByText('Login probe ?next=%2Fprotected%3Fside%3Dleft')).toBeTruthy()
  })

  it('redirige sans next quand la destination est introuvable (fallback /login)', () => {
    renderAt('/protected', 'anonymous')
    expect(screen.getByText('Login probe ?next=%2Fprotected')).toBeTruthy()
  })

  it('ne rend rien pendant la restauration de session', () => {
    renderAt('/protected', 'restoring')
    expect(screen.queryByText('PROTECTED-CONTENT')).toBeNull()
    expect(screen.queryByText(/Login probe/)).toBeNull()
  })
})

describe('RedirectIfAuth', () => {
  it('renvoie l’utilisateur connecté vers /app', () => {
    renderAt('/public-auth', 'authenticated')
    expect(screen.getByText('APP')).toBeTruthy()
  })

  it('laisse passer l’anonyme', () => {
    renderAt('/public-auth', 'anonymous')
    expect(screen.getByText('PUBLIC-AUTH-CONTENT')).toBeTruthy()
  })

  it('ne rend rien pendant la restauration de session', () => {
    renderAt('/public-auth', 'restoring')
    expect(screen.queryByText('PUBLIC-AUTH-CONTENT')).toBeNull()
    expect(screen.queryByText('APP')).toBeNull()
  })
})
