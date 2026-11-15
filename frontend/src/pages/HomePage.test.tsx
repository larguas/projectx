import { screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it } from 'vitest'
import { routes } from '@/router'
import { renderWithProviders } from '@/test/render'

describe('Page d’accueil', () => {
  it('affiche le titre et la description (smoke)', async () => {
    renderWithProviders(routes)

    expect(await screen.findByRole('heading', { name: 'Bienvenue' })).toBeVisible()
    expect(screen.getByText(/socle de l’application/i)).toBeVisible()
  })

  it('affiche la page 404 pour une route inconnue', async () => {
    renderWithProviders(routes, { initialEntries: ['/inexistant'] })

    expect(await screen.findByRole('heading', { name: 'Page introuvable' })).toBeVisible()
    expect(screen.getByRole('link', { name: /retour à l’accueil/i })).toBeVisible()
  })

  it('change de langue à la demande', async () => {
    // Ce test doit rester le dernier du fichier : il bascule l'app en anglais.
    const user = userEvent.setup()
    renderWithProviders(routes)
    await screen.findByRole('heading', { name: 'Bienvenue' })

    // Le libellé accessible est « Passer en English » (la langue cible, visible dans le bouton).
    await user.click(screen.getByRole('button', { name: /passer en english/i }))

    expect(await screen.findByRole('heading', { name: 'Welcome' })).toBeVisible()
  })
})
