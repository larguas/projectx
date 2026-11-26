import { http, HttpResponse } from 'msw'
import { screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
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

const { PricingPage } = await import('./PricingPage')
const { PLANS, makeSubscriptionMe } = await import('@/features/subscriptions/fixtures')

const O = TEST_API_ORIGIN

function renderPage() {
  return renderWithProviders([{ path: '/pricing', element: <PricingPage /> }], {
    initialEntries: ['/pricing'],
  })
}

describe('PricingPage (F19)', () => {
  it('liste les offres depuis le backend et affiche l’appel à l’inscription', async () => {
    state.status = 'unauthenticated'
    server.use(http.get(`${O}/api/v1/plans/`, () => HttpResponse.json(PLANS)))

    renderPage()

    expect(await screen.findByText('Athlète')).toBeTruthy()
    expect(screen.getByText('Coach')).toBeTruthy()
    const registerCta = screen.getAllByRole('link', { name: /Créer un compte/i })[0]!
    expect(registerCta.getAttribute('href')).toBe('/register?next=/pricing')
  })

  it('affiche une erreur honnête avec réessai quand les offres ne chargent pas', async () => {
    state.status = 'unauthenticated'
    let calls = 0
    server.use(
      http.get(`${O}/api/v1/plans/`, () => {
        calls += 1
        if (calls === 1) return new HttpResponse(null, { status: 500 })
        return new HttpResponse(null, { status: 500 }) // on reste en erreur
      }),
    )

    renderPage()

    expect(await screen.findByText('Impossible de charger les tarifs')).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Réessayer' })).toBeTruthy()
  })

  it('affiche l’état vide quand aucune offre active n’est publiée', async () => {
    state.status = 'unauthenticated'
    server.use(
      http.get(`${O}/api/v1/plans/`, () =>
        HttpResponse.json(PLANS.map((plan) => ({ ...plan, is_active: false }))),
      ),
    )

    renderPage()

    expect(await screen.findByText('Aucune offre disponible')).toBeTruthy()
  })

  it('propose le checkout à l’utilisateur connecté et affiche le message 503 honnête', async () => {
    state.status = 'authenticated'
    const checkoutCalls: unknown[] = []
    server.use(
      http.get(`${O}/api/v1/plans/`, () => HttpResponse.json(PLANS)),
      http.get(`${O}/api/v1/subscriptions/me/`, () =>
        HttpResponse.json(makeSubscriptionMe({ entitlements: ['basic'] })),
      ),
      http.post(`${O}/api/v1/subscriptions/checkout/`, async ({ request }) => {
        checkoutCalls.push(await request.json())
        return new HttpResponse(
          JSON.stringify({
            error: {
              code: 'billing_not_configured',
              message: 'Paiement non configuré.',
            },
          }),
          {
            status: 503,
            headers: { 'Content-Type': 'application/json' },
          },
        )
      }),
    )
    const user = userEvent.setup()
    renderPage()

    // L’utilisateur a « Athlète » : les autres cartes affichent « Basculer vers… ».
    await user.click(await screen.findByRole('button', { name: /Basculer vers Coach/i }))

    expect(await screen.findByText('Paiement en cours de configuration')).toBeTruthy()
    expect(screen.getByText(/Le paiement n’est pas encore disponible/)).toBeTruthy()

    // Le checkout a bien été appelé avec le slug choisi — et rien d’autre :
    // aucune donnée de paiement ne transite par l’application.
    expect(checkoutCalls).toHaveLength(1)
    const body = checkoutCalls[0] as Record<string, unknown>
    expect(body.plan).toBe('coach')
    expect(Object.keys(body).sort()).toEqual(['billing_period', 'plan'])
  })
})
