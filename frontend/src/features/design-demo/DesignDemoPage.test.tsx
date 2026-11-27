import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it } from 'vitest'

import { ThemeProvider } from '@/components/theme/ThemeProvider'
import { DesignDemoPage } from './DesignDemoPage'

/**
 * Page de démo du design system (`/_dev/design`).
 * Aucune requête réseau (données fictives) → pas de MSW.
 * Recharts se rend à 0×0 sous jsdom : on n'assert jamais l'intérieur des charts.
 */
function renderPage() {
  return render(
    <ThemeProvider>
      <DesignDemoPage />
    </ThemeProvider>,
  )
}

describe('DesignDemoPage', () => {
  it('affiche le titre de page et toutes les sections', () => {
    renderPage()
    expect(
      screen.getByRole('heading', { name: 'Design system « Apple × fitness »', level: 1 }),
    ).toBeInTheDocument()
    for (const title of [
      'Tokens',
      'Typographie',
      'Boutons',
      'Champs de formulaire',
      'Calques et navigation',
      'Retour visuel',
      'Composants métier',
    ]) {
      expect(screen.getByRole('heading', { name: title, level: 2 })).toBeInTheDocument()
    }
  })

  it('bascule le thème via le contrôle segmenté (persistance + <html>)', async () => {
    renderPage()
    const user = userEvent.setup()
    await user.click(screen.getByRole('radio', { name: 'Sombre' }))
    expect(window.localStorage.getItem('theme')).toBe('dark')
    expect(document.documentElement.dataset.theme).toBe('dark')
  })

  it('change de contenu quand on change d’onglet', async () => {
    renderPage()
    const user = userEvent.setup()
    expect(screen.queryByText('Contenu de l’onglet « Signaux ».')).not.toBeInTheDocument()
    await user.click(screen.getByRole('tab', { name: 'Signaux' }))
    expect(screen.getByText('Contenu de l’onglet « Signaux ».')).toBeInTheDocument()
  })

  it(
    'valide le formulaire : erreur sur champ vide, reset après soumission valide',
    async () => {
      renderPage()
      const user = userEvent.setup()

      await user.click(screen.getByRole('button', { name: 'Enregistrer la séance' }))
      expect(await screen.findByText('Ce champ est obligatoire.')).toBeInTheDocument()

      const input = screen.getByRole('textbox', { name: 'Nom de la séance' })
      // Une seule frappe : chaque touche déclenche un re-render de toute la page.
      await user.type(input, 'A')
      await user.click(screen.getByRole('button', { name: 'Enregistrer la séance' }))
      // Le formulaire est remis à zéro après une soumission valide.
      await waitFor(() => expect(input).toHaveValue(''))
      expect(screen.queryByText('Ce champ est obligatoire.')).not.toBeInTheDocument()
    },
    // Page très lourde (rendu complet + re-renders par touche) : budget dédié.
    10_000,
  )

  it('réessaye sur la carte de graphique en erreur', async () => {
    renderPage()
    const user = userEvent.setup()
    const message = 'Impossible de charger ces données. Vérifiez votre connexion puis réessayez.'
    expect(screen.getByText(message)).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Réessayer' }))
    expect(screen.queryByText(message)).not.toBeInTheDocument()
  })

  it("quitte l'état vide de la carte de graphique via son action", async () => {
    renderPage()
    const user = userEvent.setup()
    expect(screen.getByText('Aucune donnée sur cette période.')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Élargir la période' }))
    expect(screen.queryByText('Aucune donnée sur cette période.')).not.toBeInTheDocument()
  })

  it('pagine la table de démo (3 lignes par page, 2 pages)', async () => {
    renderPage()
    const user = userEvent.setup()
    const table = screen.getByRole('table')
    // Ligne d'en-tête + 3 séances.
    expect(within(table).getAllByRole('row')).toHaveLength(4)
    await user.click(screen.getByRole('button', { name: 'Suivant' }))
    expect(within(table).getAllByRole('row')).toHaveLength(3)
    expect(screen.getByText('Page 2 sur 2')).toBeInTheDocument()
  })
})
