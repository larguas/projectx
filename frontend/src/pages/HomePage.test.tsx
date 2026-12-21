import { screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it } from 'vitest'
import { routes } from '@/router'
import { renderWithProviders } from '@/test/render'

describe('Page d’accueil (site vitrine)', () => {
  it('affiche le hero et les principales sections (smoke)', async () => {
    renderWithProviders(routes)

    // L'en-tête a ses propres liens (« Commencer », « Se connecter ») :
    // on cible le contenu de la page, pas le layout.
    const main = screen.getByRole('main')
    expect(
      await within(main).findByRole('heading', { level: 1, name: /effort musculaire/i }),
    ).toBeVisible()
    // Boutons d'action : « Commencer » et « Se connecter » apparaissent dans le
    // hero ET dans l'appel final de fin de page.
    expect(within(main).getAllByRole('link', { name: /commencer/i }).length).toBeGreaterThanOrEqual(
      2,
    )
    expect(
      within(main).getAllByRole('link', { name: 'Se connecter' }).length,
    ).toBeGreaterThanOrEqual(2)
    // Sections clés de la page unique.
    expect(within(main).getByRole('heading', { name: 'Comment ça marche' })).toBeVisible()
    expect(
      within(main).getByRole('heading', { name: 'Tout comprendre de votre séance' }),
    ).toBeVisible()
    // Section « Application au complet » (coach IA + grille des capacités).
    expect(within(main).getByRole('heading', { name: /Bien plus qu.un capteur/ })).toBeVisible()
    expect(within(main).getByRole('heading', { name: 'Coach IA' })).toBeVisible()
    expect(within(main).getByRole('heading', { name: 'Questions fréquentes' })).toBeVisible()
    // Ancre « Application » : liens d'en-tête ET de pied de page.
    expect(screen.getAllByRole('link', { name: 'Application' }).length).toBeGreaterThanOrEqual(2)
    // Pied de page : liens légaux et contact (mailto).
    expect(screen.getByRole('link', { name: 'Mentions légales' })).toHaveAttribute(
      'href',
      '/legal/mentions',
    )
    expect(screen.getByRole('link', { name: /nous contacter/i })).toHaveAttribute(
      'href',
      expect.stringMatching(/^mailto:/),
    )
  })

  it('déplie la FAQ à la demande', async () => {
    const user = userEvent.setup()
    renderWithProviders(routes)
    await screen.findByRole('heading', { level: 1, name: /effort musculaire/i })

    const trigger = screen.getByRole('button', { name: 'De quoi ai-je besoin pour commencer ?' })
    expect(trigger).toHaveAttribute('aria-expanded', 'false')

    await user.click(trigger)

    expect(trigger).toHaveAttribute('aria-expanded', 'true')
    expect(screen.getByText(/brancher le module, vérifier les électrodes/i)).toBeVisible()
  })

  it('bascule le discours Sportifs / Coachs avec le contrôle segmenté', async () => {
    const user = userEvent.setup()
    renderWithProviders(routes)
    await screen.findByRole('heading', { level: 1, name: /effort musculaire/i })

    expect(screen.getByText('Des repères objectifs, séance après séance')).toBeVisible()

    await user.click(screen.getByRole('radio', { name: 'Coachs' }))

    expect(
      await screen.findByText('Une vue d’ensemble, avec l’accord de vos athlètes'),
    ).toBeVisible()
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
    await screen.findByRole('heading', { level: 1, name: /effort musculaire/i })

    // Sélecteur de langue : menu déroulant itérant le registre (F25/D8).
    await user.click(screen.getByRole('button', { name: 'Langue' }))
    await user.click(await screen.findByRole('menuitem', { name: 'English' }))

    expect(await screen.findByRole('heading', { level: 1, name: /muscular effort/i })).toBeVisible()
  })
})
