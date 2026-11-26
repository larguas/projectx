import { http, HttpResponse } from 'msw'
import { screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'

import { TEST_API_ORIGIN } from '@/test/api-origin'
import { renderWithProviders } from '@/test/render'
import { server } from '@/test/server'

const state = vi.hoisted(() => ({
  status: 'authenticated' as 'authenticated' | 'unauthenticated',
}))

vi.mock('@/features/authentication/useAuth', () => ({
  useAuth: () => ({ status: state.status }),
}))

vi.stubEnv('VITE_API_BASE_URL', TEST_API_ORIGIN)

const { RequireEntitlement } = await import('./RequireEntitlement')
const { makeSubscriptionMe } = await import('./fixtures')

const O = TEST_API_ORIGIN

function renderGate(entitlement: string, children = <div>CONTENU_AUTORISÉ</div>) {
  return renderWithProviders(
    [
      {
        path: '/',
        element: <RequireEntitlement entitlement={entitlement}>{children}</RequireEntitlement>,
      },
    ],
    { initialEntries: ['/'] },
  )
}

describe('RequireEntitlement (F19)', () => {
  it('affiche le contenu quand l’entitlement est présent', async () => {
    state.status = 'authenticated'
    server.use(
      http.get(`${O}/api/v1/subscriptions/me/`, () => HttpResponse.json(makeSubscriptionMe())),
    )
    renderGate('analytics')

    expect(await screen.findByText('CONTENU_AUTORISÉ')).toBeTruthy()
  })

  it('propose le repli d’upgrade quand l’entitlement est absent', async () => {
    state.status = 'authenticated'
    server.use(
      http.get(`${O}/api/v1/subscriptions/me/`, () =>
        HttpResponse.json(makeSubscriptionMe({ entitlements: ['basic'] })),
      ),
    )
    renderGate('coach')

    expect(await screen.findByText('Votre offre n’inclut pas cette section')).toBeTruthy()
    expect(screen.queryByText('CONTENU_AUTORISÉ')).toBeNull()
  })

  it('affiche le repli honnête « vérification impossible » en cas d’erreur — jamais un faux accès', async () => {
    state.status = 'authenticated'
    server.use(
      http.get(`${O}/api/v1/subscriptions/me/`, () => new HttpResponse(null, { status: 500 })),
    )
    renderGate('analytics')

    expect(await screen.findByText('Vérification des droits impossible')).toBeTruthy()
    expect(screen.queryByText('CONTENU_AUTORISÉ')).toBeNull()
  })

  it('montre le repli d’upgrade sans appel réseau aux visiteurs anonymes', async () => {
    state.status = 'unauthenticated'
    const meHandler = http.get(`${O}/api/v1/subscriptions/me/`, () =>
      HttpResponse.json(makeSubscriptionMe()),
    )
    server.use(meHandler)
    renderGate('analytics')

    expect(await screen.findByText('Votre offre n’inclut pas cette section')).toBeTruthy()
  })

  it('affiche un squelette pendant le chargement', () => {
    state.status = 'authenticated'
    server.use(
      http.get(`${O}/api/v1/subscriptions/me/`, async () => {
        await new Promise((resolve) => setTimeout(resolve, 50))
        return HttpResponse.json(makeSubscriptionMe())
      }),
    )
    renderGate('analytics')

    expect(document.querySelector('[aria-busy]')).toBeTruthy()
    expect(screen.queryByText('CONTENU_AUTORISÉ')).toBeNull()
  })
})
