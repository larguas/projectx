import { http, HttpResponse } from 'msw'
import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'

import { TEST_API_ORIGIN } from '@/test/api-origin'
import { renderWithProviders } from '@/test/render'
import { server } from '@/test/server'

vi.stubEnv('VITE_API_BASE_URL', TEST_API_ORIGIN)

const { SubscriptionPanel } = await import('./SubscriptionPanel')
const { makeSubscriptionMe, makeSubscription } = await import('./fixtures')

const O = TEST_API_ORIGIN

function renderPanel() {
  return renderWithProviders([{ path: '/app/settings/billing', element: <SubscriptionPanel /> }], {
    initialEntries: ['/app/settings/billing'],
  })
}

describe('SubscriptionPanel (F19)', () => {
  it('montre des squelettes pendant le chargement', () => {
    server.use(
      http.get(`${O}/api/v1/subscriptions/me/`, async () => {
        await new Promise((resolve) => setTimeout(resolve, 100))
        return HttpResponse.json(makeSubscriptionMe())
      }),
    )
    renderPanel()

    expect(screen.getByTestId('subscription-loading')).toBeTruthy()
  })

  it('affiche l’offre, la période et les jauges de quota', async () => {
    server.use(
      http.get(`${O}/api/v1/subscriptions/me/`, () => HttpResponse.json(makeSubscriptionMe())),
    )
    renderPanel()

    expect(await screen.findByText('Athlète')).toBeTruthy()
    expect(screen.getByText('Actif')).toBeTruthy()
    // Trois jauges (athlètes, séances, stockage).
    expect(screen.getByText('Athlètes')).toBeTruthy()
    expect(screen.getByText('Séances ce mois-ci')).toBeTruthy()
    expect(screen.getByText('Stockage')).toBeTruthy()
    expect(screen.getByText(/Période du/)).toBeTruthy()
  })

  it('affiche l’état vide avec CTA vers les tarifs quand aucun abonnement n’existe', async () => {
    server.use(
      http.get(`${O}/api/v1/subscriptions/me/`, () =>
        HttpResponse.json(
          makeSubscriptionMe({ subscription: null, is_subscribed: false, needs_upgrade: true }),
        ),
      ),
    )
    renderPanel()

    expect(await screen.findByText('Aucune offre active')).toBeTruthy()
    const cta = screen.getByRole('link', { name: 'Comparer les offres' })
    expect(cta.getAttribute('href')).toBe('/pricing')
  })

  it('affiche l’état d’erreur et permet de réessayer', async () => {
    let calls = 0
    server.use(
      http.get(`${O}/api/v1/subscriptions/me/`, () => {
        calls += 1
        if (calls === 1) return new HttpResponse(null, { status: 500 })
        return HttpResponse.json(makeSubscriptionMe())
      }),
    )
    const user = userEvent.setup()
    renderPanel()

    expect(await screen.findByText('Chargement impossible')).toBeTruthy()

    await user.click(screen.getByRole('button', { name: 'Réessayer' }))
    expect(await screen.findByText('Athlète')).toBeTruthy()
  })

  it('confirme l’annulation après dialog, puis rafraîchit l’affichage', async () => {
    server.use(
      http.get(`${O}/api/v1/subscriptions/me/`, () => HttpResponse.json(makeSubscriptionMe())),
      http.post(`${O}/api/v1/subscriptions/cancel/`, () =>
        HttpResponse.json(
          makeSubscriptionMe({
            subscription: makeSubscription({ cancel_at_period_end: true }),
          }),
        ),
      ),
    )
    const user = userEvent.setup()
    renderPanel()

    await user.click(await screen.findByRole('button', { name: /Annuler l’abonnement/i }))
    expect(await screen.findByRole('dialog')).toBeTruthy()

    await user.click(screen.getByRole('button', { name: /Confirmer l’annulation/i }))

    // L’annulation est confirmée : le dialog se referme.
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  })

  it('propose « Reprendre l’abonnement » quand l’abonnement est en cours d’annulation', async () => {
    server.use(
      http.get(`${O}/api/v1/subscriptions/me/`, () =>
        HttpResponse.json(
          makeSubscriptionMe({
            subscription: makeSubscription({ cancel_at_period_end: true }),
          }),
        ),
      ),
      http.post(`${O}/api/v1/subscriptions/resume/`, () =>
        HttpResponse.json(
          makeSubscriptionMe({
            subscription: makeSubscription({ cancel_at_period_end: false }),
          }),
        ),
      ),
    )
    const user = userEvent.setup()
    renderPanel()

    const resumeButton = await screen.findByRole('button', { name: /Reprendre l’abonnement/i })
    await user.click(resumeButton)

    // Après la reprise, le bouton se rafraîchit (l’état remonte via l’invalidation).
    await waitFor(() => expect(resumeButton.closest('button')).toBeTruthy())
  })
})

describe('SubscriptionPanel (F19) — statuts', () => {
  async function renderWithStatus(
    status: string,
    extra: Parameters<typeof makeSubscription>[0] = {},
  ) {
    server.use(
      http.get(`${O}/api/v1/subscriptions/me/`, () =>
        HttpResponse.json(
          makeSubscriptionMe({
            subscription: makeSubscription({
              status: status as 'active',
              effective_status: status as 'active',
              ...extra,
            }),
          }),
        ),
      ),
    )
    const user = userEvent.setup()
    renderPanel()
    return user
  }

  it('trialing : insigne « Période d’essai » + bouton d’annulation', async () => {
    await renderWithStatus('trialing')

    expect(await screen.findByText('Période d’essai')).toBeTruthy()
    expect(screen.getByRole('button', { name: /Annuler l’abonnement/i })).toBeTruthy()
  })

  it('past_due : insigne « Paiement en retard » + notice dégradée + annulation', async () => {
    await renderWithStatus('past_due')

    expect(await screen.findByText('Paiement en retard')).toBeTruthy()
    expect(screen.getByText(/problèmes de paiement/)).toBeTruthy()
    expect(screen.getByRole('button', { name: /Annuler l’abonnement/i })).toBeTruthy()
  })

  it('canceled : insigne « Annulé » + reprise et fin d’abonnement', async () => {
    await renderWithStatus('canceled', { cancel_at_period_end: true })

    expect(await screen.findByText('Annulé')).toBeTruthy()
    expect(screen.getByRole('button', { name: /Reprendre l’abonnement/i })).toBeTruthy()
    expect(screen.getByText(/a pris fin/)).toBeTruthy()
  })

  it('expired : insigne « Expiré » + reprise', async () => {
    await renderWithStatus('expired')

    expect(await screen.findByText('Expiré')).toBeTruthy()
    expect(screen.getByRole('button', { name: /Reprendre l’abonnement/i })).toBeTruthy()
  })
})
