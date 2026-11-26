import { http, HttpResponse } from 'msw'
import { screen, waitFor } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'

import { TEST_API_ORIGIN } from '@/test/api-origin'
import { renderWithProviders } from '@/test/render'
import { server } from '@/test/server'

const state = vi.hoisted(() => ({
  status: 'unauthenticated' as 'authenticated' | 'unauthenticated',
}))

vi.mock('@/features/authentication/useAuth', () => ({
  useAuth: () => ({ status: state.status }),
}))

vi.stubEnv('VITE_API_BASE_URL', TEST_API_ORIGIN)

const { PricingSection } = await import('./PricingSection')
const { PLANS, makeSubscriptionMe } = await import('@/features/subscriptions/fixtures')

const O = TEST_API_ORIGIN

function renderSection() {
  return renderWithProviders([{ path: '/', element: <PricingSection /> }], {
    initialEntries: ['/'],
  })
}

describe('PricingSection (F19)', () => {
  it('affiche les offres du backend (recommandé, prix réels)', async () => {
    state.status = 'unauthenticated'
    server.use(http.get(`${O}/api/v1/plans/`, () => HttpResponse.json(PLANS)))

    renderSection()

    expect(await screen.findByText('Athlète')).toBeTruthy()
    expect(screen.getByText('79 €')).toBeTruthy()
    expect(screen.getByText('Recommandé')).toBeTruthy()
    // La vitrine ne lance jamais de checkout.
    expect(screen.queryByRole('button', { name: /Choisir cette offre/i })).toBeNull()
  })

  it('retombe sur le repli statique « Offre de lancement » quand le backend ne répond pas', async () => {
    state.status = 'unauthenticated'
    server.use(http.get(`${O}/api/v1/plans/`, () => new HttpResponse(null, { status: 500 })))

    renderSection()

    expect(await screen.findByText('Offre de lancement — indicative')).toBeTruthy()
    expect(await screen.findByText('Essentiel')).toBeTruthy()
    expect(screen.getByText('Coach')).toBeTruthy()
  })

  it('marque la carte du plan actuel des utilisateurs connectés', async () => {
    state.status = 'authenticated'
    server.use(
      http.get(`${O}/api/v1/plans/`, () => HttpResponse.json(PLANS)),
      http.get(`${O}/api/v1/subscriptions/me/`, () => HttpResponse.json(makeSubscriptionMe())),
    )

    renderSection()

    await waitFor(() => {
      expect(screen.getByRole('link', { name: /Offre actuelle/i })).toBeTruthy()
    })
  })
})
