/**
 * F13 — Tests de la carte équilibre gauche / droite (composant présentatif, phase 1).
 *
 * Sous jsdom les tokens CSS ne sont pas résolus : on n'assert jamais sur des
 * couleurs, uniquement sur le texte i18n, les attributs `data-*` et les
 * largeurs inline. Les fixtures utilisent des valeurs entières pour éviter
 * les différences de formatage par locale.
 */

import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'

import { BalanceCard } from './BalanceCard'
import type { DashboardMuscle } from './types'

function muscle(overrides: Partial<DashboardMuscle> & { code: string }): DashboardMuscle {
  return {
    name: overrides.code,
    group_code: 'thigh',
    group_name: 'Cuisse',
    body_region: 'lower_limb',
    value: 0,
    sides: { left: null, right: null },
    asymmetry_pct: null,
    ...overrides,
  }
}

const VASTUS = muscle({
  code: 'vastus_lateralis',
  name: 'Vastus latéral',
  value: 450,
  sides: { left: 400, right: 500 },
  asymmetry_pct: 20,
})

describe('BalanceCard', () => {
  it('affiche une ligne par muscle avec des barres miroir proportionnelles', () => {
    render(<BalanceCard muscles={[VASTUS]} />)
    const row = screen.getByTestId('balance-row-vastus_lateralis')
    expect(row).toBeInTheDocument()
    expect(screen.getByText('Vastus latéral')).toBeInTheDocument()
    // Le côté dominant (500) fait 100 %, l'autre 400/500.
    expect(row.querySelector('[data-side="left"]')).toHaveStyle({ width: '80%' })
    expect(row.querySelector('[data-side="right"]')).toHaveStyle({ width: '100%' })
    expect(screen.getByText('400')).toBeInTheDocument()
    expect(screen.getByText('500')).toBeInTheDocument()
  })

  it('choisit le band d’affichage selon l’écart (seuils de lecture, bornes incluses)', () => {
    const cases = [
      { pct: 5, band: 'balanced' },
      { pct: 10, band: 'watch' },
      { pct: 25, band: 'watch' },
      { pct: 40, band: 'high' },
    ] as const
    for (const { pct, band } of cases) {
      const view = render(<BalanceCard muscles={[muscle({ ...VASTUS, asymmetry_pct: pct })]} />)
      const badge = view.container.querySelector(`[data-band="${band}"]`)
      expect(badge).not.toBeNull()
      // Le texte du badge contient le pourcentage.
      expect(badge?.textContent).toContain(String(pct))
      view.unmount()
    }
  })

  it('n’affiche aucun badge quand l’écart est inconnu', () => {
    render(<BalanceCard muscles={[muscle({ ...VASTUS, asymmetry_pct: null })]} />)
    expect(document.querySelector('[data-band]')).toBeNull()
  })

  it('affiche « — » et omet la barre quand un côté est manquant', () => {
    const { container } = render(
      <BalanceCard
        muscles={[muscle({ ...VASTUS, sides: { left: null, right: 500 }, asymmetry_pct: null })]}
      />,
    )
    expect(screen.getByText('—')).toBeInTheDocument()
    expect(container.querySelector('[data-side="left"]')).toBeNull()
    expect(container.querySelector('[data-side="right"]')).toHaveStyle({ width: '100%' })
  })

  it('affiche l’état vide quand aucun muscle n’est fourni', () => {
    render(<BalanceCard muscles={[]} />)
    expect(screen.getByText('Pas encore de données d’équilibre')).toBeInTheDocument()
  })

  it('affiche des squelettes en chargement', () => {
    const { container } = render(<BalanceCard muscles={[VASTUS]} loading />)
    expect(container.querySelector('[data-skeleton]')).not.toBeNull()
  })
})
