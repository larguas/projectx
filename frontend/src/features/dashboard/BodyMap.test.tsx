/**
 * F13 — Tests du schéma anatomique (wrapper de `react-muscle-highlighter`).
 *
 * Sous jsdom les tokens CSS ne sont pas résolus : on n'assert jamais sur des
 * couleurs, uniquement sur la structure (aria, ids des paths, textes) et le
 * comportement (onglets Face/Dos, sélection schéma + légende clavier, états).
 */

import { fireEvent, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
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

const THIGH = group({ code: 'thigh', name: 'Cuisse', value: 46.8, session_count: 9 })
const GLUTES = group({ code: 'glutes', name: 'Fessiers', value: 33.4, session_count: 7 })
const SHIN = group({ code: 'shin', name: 'Tibia', value: 10, session_count: 2 })

/** Path du schéma portant ce slug (la librairie rend un path par segment). */
function firstPath(container: HTMLElement, slug: string): SVGPathElement | null {
  return container.querySelector<SVGPathElement>(`path[id="${slug}"]`)
}

describe('BodyMap', () => {
  it('rend la vue face par défaut (silhouette male) avec les slugs des groupes', () => {
    const { container } = render(<BodyMap groups={[THIGH, GLUTES]} />)
    expect(container.querySelector('svg[aria-label="male-body-front"]')).not.toBeNull()
    // Silhouette décorative : conteneur masqué de l'arbre d'accessibilité
    // (la librairie met `aria-label` sur des <path> sans rôle → axe).
    expect(container.querySelector('div[aria-hidden="true"] svg')).not.toBeNull()
    // Cuisse → quadriceps en face ; fessiers (dos uniquement) absent de la vue.
    expect(firstPath(container, 'quadriceps')).not.toBeNull()
    expect(container.querySelector('path[id="gluteal"]')).toBeNull()
  })

  it('bascule vers le dos : la vue change et les slugs du dos apparaissent', async () => {
    const user = userEvent.setup()
    const { container } = render(<BodyMap groups={[THIGH, GLUTES]} />)
    expect(screen.getByRole('radiogroup', { name: 'Vue du corps' })).toBeInTheDocument()

    await user.click(screen.getByRole('radio', { name: 'Dos' }))

    expect(container.querySelector('svg[aria-label="male-body-back"]')).not.toBeNull()
    expect(container.querySelector('svg[aria-label="male-body-front"]')).toBeNull()
    // Fessiers → gluteal en dos ; cuisse (quadriceps) absente de la vue.
    expect(firstPath(container, 'gluteal')).not.toBeNull()
    expect(container.querySelector('path[id="quadriceps"]')).toBeNull()
  })

  it('la zone ciblée reste visible et marquée sur les deux vues', async () => {
    const user = userEvent.setup()
    const { container } = render(<BodyMap groups={[THIGH, GLUTES, SHIN]} activeGroupCode="thigh" />)
    // Face : quadriceps marqué (stroke épaissie), tibialis non marqué.
    expect(firstPath(container, 'quadriceps')?.getAttribute('stroke-width')).toBe('2.5')
    expect(firstPath(container, 'tibialis')?.getAttribute('stroke-width')).toBe('0')

    await user.click(screen.getByRole('radio', { name: 'Dos' }))

    // Dos : la même zone ciblée est rendue sur le slug du dos (hamstring)…
    expect(firstPath(container, 'hamstring')?.getAttribute('stroke-width')).toBe('2.5')
    // …et les autres zones de la vue restent non marquées.
    expect(firstPath(container, 'gluteal')?.getAttribute('stroke-width')).toBe('0')
  })

  it('clic sur un path du schéma : mapping inverse slug → groupe', async () => {
    const user = userEvent.setup()
    const onZoneSelect = vi.fn()
    const { container } = render(<BodyMap groups={[THIGH, GLUTES]} onZoneSelect={onZoneSelect} />)

    fireEvent.click(firstPath(container, 'quadriceps') as SVGPathElement)
    expect(onZoneSelect).toHaveBeenCalledWith('thigh')

    await user.click(screen.getByRole('radio', { name: 'Dos' }))
    fireEvent.click(firstPath(container, 'gluteal') as SVGPathElement)
    expect(onZoneSelect).toHaveBeenLastCalledWith('glutes')
  })

  it('clic sur un slug non mappé : aucune sélection', () => {
    const onZoneSelect = vi.fn()
    const { container } = render(<BodyMap groups={[THIGH]} onZoneSelect={onZoneSelect} />)
    // `knees` est dans l'asset de la vue face mais ne correspond à aucun groupe.
    fireEvent.click(firstPath(container, 'knees') as SVGPathElement)
    expect(onZoneSelect).not.toHaveBeenCalled()
  })

  it('légende : le clic sélectionne le groupe', async () => {
    const user = userEvent.setup()
    const onZoneSelect = vi.fn()
    render(<BodyMap groups={[THIGH, GLUTES]} onZoneSelect={onZoneSelect} />)

    await user.click(screen.getByRole('button', { name: 'Cuisse' }))
    expect(onZoneSelect).toHaveBeenCalledWith('thigh')
  })

  it('légende : navigable au clavier (Entrée et Espace)', async () => {
    const user = userEvent.setup()
    const onZoneSelect = vi.fn()
    render(<BodyMap groups={[THIGH, GLUTES]} onZoneSelect={onZoneSelect} />)

    const button = screen.getByRole('button', { name: 'Fessiers' })
    button.focus()
    await user.keyboard('{Enter}')
    expect(onZoneSelect).toHaveBeenLastCalledWith('glutes')
    // Espace en caractère littéral : le jeton « {Space} » ne déclenche pas le
    // clic au keyup sous jsdom (quirk user-event 14.6.x).
    await user.keyboard(' ')
    expect(onZoneSelect).toHaveBeenCalledTimes(2)
  })

  it('légende : aria-pressed sur le groupe actif seulement', () => {
    render(<BodyMap groups={[THIGH, GLUTES]} activeGroupCode="thigh" onZoneSelect={() => {}} />)
    expect(screen.getByRole('button', { name: 'Cuisse' })).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByRole('button', { name: 'Fessiers' })).toHaveAttribute(
      'aria-pressed',
      'false',
    )
  })

  it('rend la silhouette féminine quand gender est « female »', () => {
    const { container } = render(<BodyMap groups={[THIGH]} gender="female" />)
    expect(container.querySelector('svg[aria-label="female-body-front"]')).not.toBeNull()
  })

  it('affiche un squelette en chargement', () => {
    const { container } = render(<BodyMap groups={[THIGH]} loading />)
    expect(container.querySelectorAll('[data-skeleton]').length).toBeGreaterThan(0)
  })

  it('affiche le message vide quand aucun groupe n’est fourni (pas de légende)', () => {
    render(<BodyMap groups={[]} onZoneSelect={() => {}} />)
    expect(screen.getByText('Pas encore d’activité musculaire mesurée')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Cuisse' })).toBeNull()
  })

  it('sans onZoneSelect : la légende n’est pas rendue (composant présentatif)', () => {
    const { container } = render(<BodyMap groups={[THIGH]} />)
    expect(container.querySelector('[role="list"]')).toBeNull()
  })
})
