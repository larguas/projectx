/**
 * F13 — Tests de la carte activité musculaire (composant présentatif, phase 1).
 *
 * Sous jsdom les tokens CSS ne sont pas résolus : on n'assert jamais sur des
 * couleurs, uniquement sur le texte i18n, les attributs `data-*` et les
 * largeurs inline. Les fixtures utilisent des valeurs entières pour éviter
 * les différences de formatage par locale.
 */

import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'

import { MuscleActivityCard } from './MuscleActivityCard'
import type { DashboardMuscleGroup } from './types'

function group(overrides: Partial<DashboardMuscleGroup> & { code: string }): DashboardMuscleGroup {
  return {
    name: overrides.code,
    body_region: 'lower_limb',
    value: 0,
    session_count: 0,
    trend: [],
    ...overrides,
  }
}

const THIGH = group({
  code: 'thigh',
  name: 'Cuisse',
  value: 600,
  session_count: 3,
  trend: [
    { date: '2026-10-01', value: 400 },
    { date: '2026-11-01', value: 500 },
  ],
})
const GLUTES = group({ code: 'glutes', name: 'Fessiers', value: 300, session_count: 12 })

describe('MuscleActivityCard', () => {
  it('affiche les groupes dans l’ordre fourni, avec des barres proportionnelles', () => {
    const { container } = render(<MuscleActivityCard groups={[THIGH, GLUTES]} />)
    const rows = Array.from(container.querySelectorAll('[data-testid^="muscle-row-"]'))
    expect(rows.map((row) => row.getAttribute('data-testid'))).toEqual([
      'muscle-row-thigh',
      'muscle-row-glutes',
    ])
    // 600/600 → 100 %, 300/600 → 50 %.
    expect(screen.getByTestId('muscle-row-thigh').querySelector('[data-bar]')).toHaveStyle({
      width: '100%',
    })
    expect(screen.getByTestId('muscle-row-glutes').querySelector('[data-bar]')).toHaveStyle({
      width: '50%',
    })
  })

  it('affiche la valeur moyenne formatée, l’unité et le compteur de séances pluralisé', () => {
    render(<MuscleActivityCard groups={[THIGH, GLUTES]} />)
    const thigh = screen.getByTestId('muscle-row-thigh')
    expect(thigh.textContent).toContain('600')
    expect(thigh.textContent).toContain('µV')
    expect(screen.getByText('12 séances')).toBeInTheDocument()
    // Pas de tendance sans série de points : pas de libellé de variation.
    expect(screen.getByTestId('muscle-row-glutes').textContent).not.toContain('sur la période')
  })

  it('affiche une tendance en hausse quand le dernier point dépasse le premier', () => {
    render(<MuscleActivityCard groups={[group({ ...THIGH, session_count: 1 })]} />)
    const row = screen.getByTestId('muscle-row-thigh')
    // (500 − 400) / 400 → 25 % ; libellé sr-only de la direction.
    expect(row.textContent).toContain('25')
    expect(screen.getByText('en hausse sur la période')).toBeInTheDocument()
    expect(screen.getByText('1 séance')).toBeInTheDocument()
  })

  it('affiche une tendance en baisse quand le dernier point est inférieur', () => {
    render(
      <MuscleActivityCard
        groups={[
          group({
            ...THIGH,
            trend: [
              { date: '2026-10-01', value: 500 },
              { date: '2026-11-01', value: 400 },
            ],
          }),
        ]}
      />,
    )
    // (400 − 500) / 500 → 20 % ; libellé sr-only de la direction.
    expect(screen.getByTestId('muscle-row-thigh').textContent).toContain('20')
    expect(screen.getByText('en baisse sur la période')).toBeInTheDocument()
  })

  it('affiche une tendance stable quand les points sont constants', () => {
    render(
      <MuscleActivityCard
        groups={[
          group({
            ...THIGH,
            trend: [
              { date: '2026-10-01', value: 400 },
              { date: '2026-11-01', value: 400 },
            ],
          }),
        ]}
      />,
    )
    expect(screen.getByText('stable sur la période')).toBeInTheDocument()
  })

  it('affiche l’état vide quand aucun groupe n’est fourni', () => {
    render(<MuscleActivityCard groups={[]} />)
    expect(screen.getByText('Pas encore d’activité musculaire')).toBeInTheDocument()
  })

  it('affiche des squelettes en chargement', () => {
    const { container } = render(<MuscleActivityCard groups={[THIGH]} loading />)
    expect(container.querySelector('[data-skeleton]')).not.toBeNull()
  })
})
