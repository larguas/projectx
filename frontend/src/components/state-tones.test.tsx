/**
 * F13 — Tests du ton « inverse » des états partagés (fond sombre immersif).
 *
 * Sous jsdom, les tokens CSS ne sont pas résolus : on n'assert sur les classes
 * que côté markup (pas de couleurs).
 */

import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'

import { CaveatList } from './CaveatList'
import { EmptyState } from './EmptyState'
import { ErrorState } from './ErrorState'

describe('EmptyState — ton inverse', () => {
  it('applique les classes du ton inverse sur le conteneur et la pastille', () => {
    render(<EmptyState tone="inverse" title="Vide sombre" />)
    expect(screen.getByText('Vide sombre').closest('div')?.parentElement?.className).toContain(
      'bg-inverse-tile/40',
    )
    expect(screen.getByText('Vide sombre').closest('p')?.className).toContain(
      'text-inverse-foreground',
    )
  })

  it('sans ton, reste inchangé (ton défaut)', () => {
    render(<EmptyState title="Vide clair" />)
    expect(screen.getByText('Vide clair').closest('p')?.className).not.toContain(
      'text-inverse-foreground',
    )
  })
})

describe('ErrorState — ton inverse', () => {
  it('applique les classes du ton inverse', () => {
    render(<ErrorState tone="inverse" title="Erreur sombre" />)
    const alert = screen.getByRole('alert')
    expect(alert.className).toContain('bg-inverse-tile/40')
    expect(screen.getByText('Erreur sombre').closest('p')?.className).toBeTruthy()
  })

  it('sans ton, reste inchangé (ton défaut)', () => {
    render(<ErrorState title="Erreur claire" />)
    expect(screen.getByRole('alert').className).not.toContain('bg-inverse-tile/40')
  })
})

describe('CaveatList — ton inverse', () => {
  it('applique les classes du ton inverse', () => {
    render(<CaveatList tone="inverse" items={['Réserve sombre']} />)
    const item = screen.getByText('Réserve sombre')
    const container = item.closest('div')
    expect(container?.className).toContain('bg-inverse-tile/60')
    expect(container?.className).toContain('text-inverse-muted')
  })

  it('sans items, ne rend rien', () => {
    const { container } = render(<CaveatList tone="inverse" items={[]} />)
    expect(container).toBeEmptyDOMElement()
  })
})
