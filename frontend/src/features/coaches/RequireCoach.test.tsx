import { http, HttpResponse } from 'msw'
import { screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'

import { TEST_API_ORIGIN } from '@/test/api-origin'
import { renderWithProviders } from '@/test/render'
import { server } from '@/test/server'

vi.stubEnv('VITE_API_BASE_URL', TEST_API_ORIGIN)

const { RequireCoach } = await import('./RequireCoach')

const O = TEST_API_ORIGIN

const COACH = {
  id: '33333333-3333-4333-8333-333333333333',
  organization_name: 'Studio Performance',
  bio: 'Préparateur physique.',
  created_at: '2026-01-01T00:00:00Z',
  updated_at: '2026-01-01T00:00:00Z',
  photo: null,
}

function renderGuard() {
  return renderWithProviders(
    [
      {
        path: '/app/coach',
        element: (
          <RequireCoach>
            <div>Espace coach</div>
          </RequireCoach>
        ),
      },
    ],
    { initialEntries: ['/app/coach'] },
  )
}

describe('garde coach (F16)', () => {
  it('rend les enfants quand le profil coach est activé', async () => {
    server.use(http.get(`${O}/api/v1/coaches/me/`, () => HttpResponse.json(COACH)))
    renderGuard()

    expect(await screen.findByText('Espace coach')).toBeTruthy()
  })

  it("affiche la page d'offre requise quand le profil n'est pas encore activé (404)", async () => {
    server.use(
      http.get(`${O}/api/v1/coaches/me/`, () =>
        HttpResponse.json({ error: { code: 'not_found', message: 'Not found' } }, { status: 404 }),
      ),
    )
    renderGuard()

    expect(await screen.findByText('Offre Coach requise')).toBeTruthy()
    expect(screen.queryByText('Espace coach')).toBeNull()
  })

  it("affiche la page d'offre requise sans abonnement Coach actif (403)", async () => {
    server.use(
      http.get(`${O}/api/v1/coaches/me/`, () =>
        HttpResponse.json(
          { error: { code: 'subscription_required', message: 'No subscription' } },
          { status: 403 },
        ),
      ),
    )
    renderGuard()

    expect(await screen.findByText('Offre Coach requise')).toBeTruthy()
    expect(screen.queryByText('Espace coach')).toBeNull()
    expect(screen.queryByText(/No subscription/)).toBeNull()
  })

  it("affiche un état d'erreur sur 5xx", async () => {
    server.use(http.get(`${O}/api/v1/coaches/me/`, () => new HttpResponse(null, { status: 500 })))
    renderGuard()

    expect(await screen.findByText('Impossible de vérifier votre profil coach')).toBeTruthy()
    expect(screen.queryByText('Espace coach')).toBeNull()
  })

  it("affiche un état d'erreur sur 403 non lié à l'abonnement", async () => {
    server.use(
      http.get(`${O}/api/v1/coaches/me/`, () =>
        HttpResponse.json({ error: { code: 'forbidden', message: 'Nope' } }, { status: 403 }),
      ),
    )
    renderGuard()

    expect(await screen.findByText('Impossible de vérifier votre profil coach')).toBeTruthy()
    expect(screen.queryByText('Espace coach')).toBeNull()
  })
})
