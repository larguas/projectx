import { screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'

import { TEST_API_ORIGIN } from '@/test/api-origin'
import { renderWithProviders } from '@/test/render'

vi.stubEnv('VITE_API_BASE_URL', TEST_API_ORIGIN)

const { PlanCard } = await import('./PlanCard')
const { PLANS } = await import('./fixtures')

function renderCard(ui: React.ReactElement) {
  return renderWithProviders([{ path: '/pricing', element: ui }], {
    initialEntries: ['/pricing'],
  })
}

const ATHLETE = PLANS[1]!

describe('PlanCard (F19)', () => {
  it('affiche un plan backend : prix annuel, features, badge recommandé et CTA d’inscription', () => {
    renderCard(<PlanCard plan={ATHLETE} billing="annual" authenticated={false} />)

    expect(screen.getByText('Athlète')).toBeTruthy()
    expect(screen.getByText('79 €')).toBeTruthy()
    expect(screen.getByText('Recommandé')).toBeTruthy()
    expect(screen.getByText('Analyses et qualité')).toBeTruthy()

    const cta = screen.getByRole('link', { name: /Créer un compte/i })
    expect(cta.getAttribute('href')).toBe('/register?next=/pricing')
  })

  it('propose à un utilisateur authentifié un bouton checkout, pas de faux paiement', () => {
    const onCheckout = vi.fn()
    renderCard(
      <PlanCard plan={ATHLETE} billing="annual" authenticated={true} onCheckout={onCheckout} />,
    )

    const cta = screen.getByRole('button', { name: /Choisir cette offre/i })
    cta.click()
    expect(onCheckout).toHaveBeenCalledWith('athlete')
  })

  it('marque la carte du plan actuel comme « Offre actuelle » avec lien vers les réglages', () => {
    renderCard(
      <PlanCard plan={ATHLETE} billing="annual" authenticated={true} currentPlanSlug="athlete" />,
    )

    const cta = screen.getByRole('link', { name: /Offre actuelle/i })
    expect(cta.getAttribute('href')).toBe('/app/settings/billing')
  })

  it('propose « Reprendre dès maintenant » quand l’abonnement est en cours d’annulation', () => {
    renderCard(
      <PlanCard
        plan={ATHLETE}
        billing="annual"
        authenticated={true}
        currentPlanSlug="athlete"
        cancelPending={true}
      />,
    )

    const cta = screen.getByRole('link', { name: /Reprendre dès maintenant/i })
    expect(cta.getAttribute('href')).toBe('/app/settings/billing')
  })

  it('affiche le repli statique (vitrine) sans checkout : CTA simple de la vitrine', () => {
    renderCard(
      <PlanCard
        plan={{ id: 'essential', recommended: false }}
        billing="annual"
        authenticated={false}
      />,
    )

    // Repli statique : prix indicatifs, pas de checkout.
    const cta = screen.getByRole('link', { name: /Être averti au lancement/i })
    expect(cta.getAttribute('href')).toBe('/register?next=/pricing')
    // Les données réelles du plan ne fuient pas dans le repli statique.
    expect(screen.queryByText('Athlète')).toBeNull()
  })

  it('affiche le prix mensuel quand la bascule mensuel est active', () => {
    renderCard(<PlanCard plan={ATHLETE} billing="monthly" authenticated={false} />)

    expect(screen.getByText('9,90 €')).toBeTruthy()
  })
})
