/**
 * F13 — Tests de la carte d'indicateur (ajout de la pastille d'icône, phase 1).
 *
 * L'assertion porte sur le texte et les classes de la pastille : sous jsdom
 * les tokens CSS ne sont pas résolus, on n'assert jamais sur des couleurs.
 */

import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'

import { StatCard } from './StatCard'

describe('StatCard', () => {
  it('affiche le libellé et la valeur', () => {
    render(<StatCard label="Volume hebdomadaire" value={45} unit="min" />)
    expect(screen.getByText('Volume hebdomadaire')).toBeInTheDocument()
    expect(screen.getByText('45')).toBeInTheDocument()
  })

  it('affiche la pastille d’icône en tête du contenu quand icon est fourni', () => {
    render(
      <StatCard
        label="Volume hebdomadaire"
        value={45}
        icon={<span data-testid="stat-icon" />}
        iconClassName="bg-chart-1/15 text-chart-1"
      />,
    )
    const icon = screen.getByTestId('stat-icon')
    expect(icon).toBeInTheDocument()
    // La pastille porte les classes fournies et l’icône est son contenu.
    const pill = icon.closest('div')
    expect(pill?.className).toContain('size-9')
    expect(pill?.className).toContain('rounded-full')
    expect(pill?.className).toContain('bg-chart-1/15')
    expect(pill?.className).toContain('text-chart-1')
  })

  it('reste strictement identique sans icône (pas de pastille)', () => {
    const { container } = render(<StatCard label="Volume hebdomadaire" value={45} />)
    expect(container.querySelector('.size-9')).toBeNull()
    expect(screen.getByText('Volume hebdomadaire')).toBeInTheDocument()
  })
})
