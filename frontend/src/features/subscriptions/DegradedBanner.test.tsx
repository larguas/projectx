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

const { DegradedBanner } = await import('./DegradedBanner')
const { makeSubscriptionMe, makeSubscription } = await import('./fixtures')

const O = TEST_API_ORIGIN

function renderBanner() {
  return renderWithProviders([{ path: '/', element: <DegradedBanner /> }], {
    initialEntries: ['/'],
  })
}

describe('DegradedBanner (F19)', () => {
  it('affiche la bannière pour un abonnement impayé et renvoie vers les réglages', async () => {
    state.status = 'authenticated'
    server.use(
      http.get(`${O}/api/v1/subscriptions/me/`, () =>
        HttpResponse.json(
          makeSubscriptionMe({
            needs_upgrade: true,
            subscription: makeSubscription({
              status: 'past_due',
              effective_status: 'past_due',
            }),
          }),
        ),
      ),
    )
    renderBanner()

    expect(await screen.findByText('Abonnement en difficulté')).toBeTruthy()
    const link = screen.getByRole('link', { name: /gérer mon abonnement/i })
    expect(link.getAttribute('href')).toBe('/app/settings/billing')
  })

  it('ne s’affiche pas pour un abonnement actif', async () => {
    state.status = 'authenticated'
    server.use(
      http.get(`${O}/api/v1/subscriptions/me/`, () => HttpResponse.json(makeSubscriptionMe())),
    )
    renderBanner()

    // La bannière ne s’affiche jamais dans ce cas, même après chargement.
    await new Promise((resolve) => setTimeout(resolve, 150))
    expect(screen.queryByText('Abonnement en difficulté')).toBeNull()
  })

  it('silencieux en cas d’erreur (fail-open) — aucune bannière', async () => {
    state.status = 'authenticated'
    server.use(
      http.get(`${O}/api/v1/subscriptions/me/`, () => new HttpResponse(null, { status: 500 })),
    )
    renderBanner()

    await new Promise((resolve) => setTimeout(resolve, 150))
    expect(screen.queryByText('Abonnement en difficulté')).toBeNull()
  })

  it('ne s’affiche pas pour un visiteur anonyme', async () => {
    state.status = 'unauthenticated'
    const meHandler = http.get(`${O}/api/v1/subscriptions/me/`, () =>
      HttpResponse.json(
        makeSubscriptionMe({
          needs_upgrade: true,
          subscription: makeSubscription({
            status: 'past_due',
            effective_status: 'past_due',
          }),
        }),
      ),
    )
    server.use(meHandler)
    renderBanner()

    await new Promise((resolve) => setTimeout(resolve, 150))
    expect(screen.queryByText('Abonnement en difficulté')).toBeNull()
  })
})
