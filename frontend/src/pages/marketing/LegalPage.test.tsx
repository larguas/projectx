import { screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { routes } from '@/router'
import { renderWithProviders } from '@/test/render'

/** Pages légales provisoires (F04) : titre, avertissement, contenu structuré. */
describe('Pages légales', () => {
  it('affiche les mentions légales avec l’avertissement provisoire', async () => {
    renderWithProviders(routes, { initialEntries: ['/legal/mentions'] })

    expect(await screen.findByRole('heading', { name: 'Mentions légales' })).toBeVisible()
    expect(screen.getByText(/modèle provisoire/i)).toBeVisible()
    expect(screen.getByRole('heading', { name: 'Éditeur du site' })).toBeVisible()
  })

  it('affiche la politique de confidentialité', async () => {
    renderWithProviders(routes, { initialEntries: ['/legal/confidentialite'] })

    expect(
      await screen.findByRole('heading', { name: 'Politique de confidentialité' }),
    ).toBeVisible()
    expect(screen.getByText(/modèle provisoire/i)).toBeVisible()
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
