/**
 * F13 — Tests du schéma anatomique (composant présentatif, phase 1).
 *
 * Sous jsdom les tokens CSS ne sont pas résolus : on n'assert jamais sur des
 * couleurs, uniquement sur les attributs `data-*`, les `<title>` et le texte.
 */

import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'

import { BodyMap } from './BodyMap'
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

const THIGH = group({ code: 'thigh', name: 'Cuisse', value: 600, session_count: 8 })
const GLUTES = group({ code: 'glutes', name: 'Fessiers', value: 300, session_count: 4 })

describe('BodyMap', () => {
  it('affiche les zones des groupes fournis, avec le libellé dans le <title>', () => {
    const { container } = render(<BodyMap groups={[THIGH, GLUTES]} />)
    expect(container.querySelector('[data-zone="thigh"]')).not.toBeNull()
    expect(container.querySelector('[data-zone="glutes"]')).not.toBeNull()
    const titles = Array.from(container.querySelectorAll('[data-zone="thigh"] title'))
    expect(titles.length).toBeGreaterThan(0)
    expect(titles[0]?.textContent).toContain('Cuisse')
  })

  it('rend une zone bilatérale en deux formes gauche / droite (avant et arrière)', () => {
    const { container } = render(<BodyMap groups={[THIGH]} />)
    // La cuisse est présente sur les deux silhouettes : une paire G/D chacune.
    expect(container.querySelectorAll('[data-zone="thigh"][data-side="left"]')).toHaveLength(2)
    expect(container.querySelectorAll('[data-zone="thigh"][data-side="right"]')).toHaveLength(2)
  })

  it('marque la zone active sans toucher aux autres', () => {
    const { container } = render(<BodyMap groups={[THIGH, GLUTES]} activeGroupCode="glutes" />)
    expect(container.querySelector('[data-zone="glutes"][data-active="true"]')).not.toBeNull()
    expect(container.querySelector('[data-zone="thigh"][data-active]')).toBeNull()
  })

  it('rend les zones sélectionnables au clavier quand onZoneSelect est fourni', () => {
    const onZoneSelect = vi.fn()
    const { container } = render(<BodyMap groups={[THIGH, GLUTES]} onZoneSelect={onZoneSelect} />)
    const shape = container.querySelector('[data-zone="glutes"]')
    expect(shape).not.toBeNull()
    const zone = shape?.closest('g') as SVGElement | null
    expect(zone?.getAttribute('role')).toBe('button')
    fireEvent.keyDown(zone as Element, { key: 'Enter' })
    expect(onZoneSelect).toHaveBeenCalledWith('glutes')
  })

  it('affiche le message vide quand aucun groupe n’est fourni', () => {
    render(<BodyMap groups={[]} />)
    expect(screen.getByText('Pas encore d’activité musculaire mesurée')).toBeInTheDocument()
  })

  it('affiche un squelette en chargement', () => {
    const { container } = render(<BodyMap groups={[THIGH]} loading />)
    expect(container.querySelector('[data-skeleton]')).not.toBeNull()
  })
})
