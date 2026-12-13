import { screen, within } from '@testing-library/react'
import type { RouteObject } from 'react-router'
import { describe, expect, it } from 'vitest'

import { renderWithProviders } from '@/test/render'

import { PlatformSection } from './PlatformSection'

const routes: RouteObject[] = [{ path: '/', element: <PlatformSection /> }]

/** Nombre de capacités de la grille (cf. `CAPABILITIES` dans le composant). */
const CAPABILITY_COUNT = 9

describe('PlatformSection (F04 — application au complet)', () => {
  it('affiche le titre, la vedette Coach IA et la grille des capacités', () => {
    renderWithProviders(routes)

    expect(screen.getByRole('heading', { level: 2, name: 'Bien plus qu’un capteur' })).toBeVisible()

    // Vedette : le Coach IA (carte sombre inversée).
    expect(screen.getByRole('heading', { level: 3, name: 'Coach IA' })).toBeVisible()
    expect(screen.getByText(/aucune donnée ne quitte l’instance/)).toBeVisible()

    // Grille : les 9 capacités + la vedette = 10 titres h3.
    expect(screen.getAllByRole('heading', { level: 3 })).toHaveLength(CAPABILITY_COUNT + 1)
    expect(screen.getByRole('heading', { name: 'Séances & annotations' })).toBeVisible()
    expect(screen.getByRole('heading', { name: 'Poids de corps' })).toBeVisible()
    expect(screen.getByRole('heading', { name: 'Confidentialité & RGPD' })).toBeVisible()
  })

  it('la maquette de discussion est décorative (masquée aux lecteurs d’écran)', () => {
    const { container } = renderWithProviders(routes)

    // La bulle illustrative existe bien dans le DOM…
    expect(screen.getByText('Débriefie ma dernière séance')).toBeVisible()
    // … mais son conteneur est aria-hidden : le sens est porté par les textes.
    const mock = screen.getByText('Débriefie ma dernière séance').closest('[aria-hidden="true"]')
    expect(mock).not.toBeNull()
    expect(container.querySelectorAll('[aria-hidden="true"]').length).toBeGreaterThan(0)
  })

  it('la section porte son ancre et reste cadrée dans le conteneur marketing', () => {
    renderWithProviders(routes)

    const section = screen
      .getByRole('heading', { name: 'Bien plus qu’un capteur' })
      .closest('section')
    expect(section).not.toBeNull()
    expect(section).toHaveAttribute('id', 'application')
    expect(section).toHaveAttribute('tabindex', '-1')
    expect(section?.className).toContain('max-w-(--container-marketing)')
    // L'intro décrit la promesse de la section.
    expect(
      within(section as HTMLElement).getByText(/l’application couvre tout votre entraînement/),
    ).toBeVisible()
  })
})
