import { screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'

import { renderWithProviders } from '@/test/render'

import { ReportsPanel } from './ReportsPanel'

/**
 * Raccourcis des rapports (F16) : aucun appel API, pas de handler MSW —
 * on vérifie uniquement les quatre cartes et leurs cibles.
 */
describe('Espace coach — rapports (F16)', () => {
  it('liste les quatre vues de synthèse avec leurs liens', async () => {
    renderWithProviders([{ path: '/app/reports', element: <ReportsPanel /> }], {
      initialEntries: ['/app/reports'],
    })

    // Les quatre cartes (titre + lien cible).
    const cards: Array<[string, string]> = [
      ['Tableau de bord', '/app'],
      ['Séances', '/app/sessions'],
      ['Progression & équilibre', '/app/comparisons'],
      ['Espace coach', '/app/coach'],
    ]
    for (const [title, to] of cards) {
      const card = await screen.findByText(title)
      expect(card.closest('a')).toHaveAttribute('href', to)
    }

    // Un lien par carte, pas plus.
    expect(screen.getAllByRole('link')).toHaveLength(4)
  })
})
