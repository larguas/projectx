import { screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { routes } from '@/router'
import { renderWithProviders } from '@/test/render'

/** Pages légales (F04) : titre, note de révision, contenu structuré. */
describe('Pages légales', () => {
  it('affiche les mentions légales avec la note de révision', async () => {
    renderWithProviders(routes, { initialEntries: ['/legal/mentions'] })

    expect(await screen.findByRole('heading', { name: 'Mentions légales' })).toBeVisible()
    expect(
      screen.getByText(/en attente de validation par un professionnel du droit/i),
    ).toBeVisible()
    expect(screen.getByRole('heading', { name: 'Éditeur du site' })).toBeVisible()
  })

  it('affiche la politique de confidentialité avec la note de révision', async () => {
    renderWithProviders(routes, { initialEntries: ['/legal/confidentialite'] })

    expect(
      await screen.findByRole('heading', { name: 'Politique de confidentialité' }),
    ).toBeVisible()
    expect(
      screen.getByText(/en attente de validation par un professionnel du droit/i),
    ).toBeVisible()
  })

  it('affiche les CGU avec le nom du produit interpolé', async () => {
    renderWithProviders(routes, { initialEntries: ['/legal/cgu'] })

    expect(
      await screen.findByRole('heading', { name: 'Conditions générales d’utilisation' }),
    ).toBeVisible()
    // « Ces conditions régissent l'utilisation du service EMG… » ({{app}}).
    expect(screen.getByText(/service EMG/i)).toBeVisible()
  })
})
