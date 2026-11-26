import { screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'

import { TEST_API_ORIGIN } from '@/test/api-origin'
import { renderWithProviders } from '@/test/render'

const state = vi.hoisted(() => ({
  status: 'authenticated' as 'authenticated' | 'unauthenticated',
}))

vi.mock('@/features/authentication/useAuth', () => ({
  useAuth: () => ({ status: state.status }),
}))

vi.stubEnv('VITE_API_BASE_URL', TEST_API_ORIGIN)

const { BillingSuccessPage } = await import('./BillingReturnPage')
const { BillingCancelPage } = await import('./BillingReturnPage')

function renderPage(ui: React.ReactElement, initialEntries: string[] = ['/billing/success']) {
  return renderWithProviders([{ path: '/billing/success', element: ui }], { initialEntries })
}

describe('BillingReturnPage (F19)', () => {
  it('success : copie honnête sur le paiement hébergé + CTA vers les réglages', async () => {
    state.status = 'authenticated'
    renderPage(<BillingSuccessPage />)

    expect(await screen.findByText('Paiement en cours de traitement')).toBeTruthy()
    expect(screen.getByText(/hébergé par notre prestataire/)).toBeTruthy()
    // Lucide claim: nothing was transferred by the app.
    const cta = screen.getByRole('link', { name: /Voir mon abonnement/i })
    expect(cta.getAttribute('href')).toBe('/app/settings/billing')
  })

  it('success : mention discrète du paiement non configuré', async () => {
    state.status = 'authenticated'
    renderPage(<BillingSuccessPage />)

    expect(
      await screen.findByText('Le paiement est encore en cours de configuration.'),
    ).toBeTruthy()
  })

  it('success : affiche la mention « en cours de traitement » avec un paramètre de session', async () => {
    state.status = 'authenticated'
    // URL with a session_id → honest "still processing" line (never a fake confirmation).
    window.history.replaceState({}, '', '/billing/success?session_id=cs_ABC123')
    renderPage(<BillingSuccessPage />, ['/billing/success?session_id=cs_ABC123'])

    expect(await screen.findByText('Le paiement est encore en cours de traitement.')).toBeTruthy()
    window.history.replaceState({}, '', '/billing/success')
  })

  it('cancel : copie honnête « Rien n’a été prélevé » + CTA vers les tarifs', async () => {
    state.status = 'authenticated'
    renderWithProviders([{ path: '/billing/cancel', element: <BillingCancelPage /> }], {
      initialEntries: ['/billing/cancel'],
    })

    expect(await screen.findByText('Paiement annulé')).toBeTruthy()
    expect(screen.getByText(/Rien n’a été prélevé/)).toBeTruthy()
    const cta = screen.getByRole('link', { name: /Voir les tarifs/i })
    expect(cta.getAttribute('href')).toBe('/pricing')
  })

  it('success : visiteur anonyme → CTA vers l’accueil', async () => {
    state.status = 'unauthenticated'
    renderPage(<BillingSuccessPage />)

    const cta = await screen.findByRole('link', { name: /Voir mon abonnement/i })
    expect(cta.getAttribute('href')).toBe('/')
  })
})
