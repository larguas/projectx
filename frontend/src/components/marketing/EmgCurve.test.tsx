import { render } from '@testing-library/react'
import { describe, expect, it } from 'vitest'

import { buildEmgSamples, EmgCurve } from './EmgCurve'

describe('EmgCurve (visuel décoratif F04)', () => {
  it('est purement décorative : svg aria-hidden, aucun rôle', () => {
    const { container } = render(<EmgCurve seed={3} />)

    const svg = container.querySelector('svg')
    expect(svg).not.toBeNull()
    expect(svg).toHaveAttribute('aria-hidden', 'true')
  })

  it('produit un signal stable pour une même graine (pas d’aléatoire au re-render)', () => {
    const { container: first } = render(<EmgCurve seed={42} />)
    const { container: second } = render(<EmgCurve seed={42} />)

    expect(first.querySelector('svg path')?.getAttribute('d')).toBe(
      second.querySelector('svg path')?.getAttribute('d'),
    )
  })

  it('mode statique : zone + tracé unique, animé au chargement', () => {
    const { container } = render(<EmgCurve seed={3} />)

    expect(container.querySelectorAll('path')).toHaveLength(2)
    expect(container.querySelector('.emg-curve-line')).not.toBeNull()
    expect(container.querySelector('.emg-live')).toBeNull()
  })

  it('mode live : deux copies du signal dans un groupe défilant, sans tracé progressif', () => {
    const { container } = render(<EmgCurve seed={3} live />)

    // Groupe défilant présent, avec deux copies (zone + tracé) chacune.
    const group = container.querySelector('.emg-live')
    expect(group).not.toBeNull()
    expect(container.querySelectorAll('path')).toHaveLength(4)
    // La distance de boucle est portée par une variable CSS posée sur le svg.
    expect(container.querySelector('svg')?.style.getPropertyValue('--emg-shift')).toBe('-720px')
    // Pas de tracé progressif en mode live (le signal défile au lieu d’être dessiné).
    expect(container.querySelector('.emg-curve-line')).toBeNull()
  })

  it('mode live : le signal est estompé aux bords pour un bouclage sans couture', () => {
    const { container } = render(<EmgCurve seed={3} live />)

    // Le premier point du tracé (x=0) doit être ramenée sur la ligne de base.
    const line = container.querySelectorAll('path')[1].getAttribute('d') ?? ''
    expect(line).toMatch(/^M 0 90\.0 /)
  })
})

describe('buildEmgSamples (source unique du réticule bento, F04)', () => {
  it('est déterministe pour une même graine', () => {
    expect(buildEmgSamples(3)).toEqual(buildEmgSamples(3))
  })

  it('renvoie un signal différent pour une autre graine', () => {
    expect(buildEmgSamples(3)).not.toEqual(buildEmgSamples(4))
  })

  it('bornes : x dans le viewBox du signal, activity ∈ [0, 1]', () => {
    const samples = buildEmgSamples(42)
    expect(samples.length).toBeGreaterThan(0)
    for (const sample of samples) {
      expect(sample.x).toBeGreaterThanOrEqual(0)
      expect(sample.x).toBeLessThanOrEqual(720)
      expect(sample.activity).toBeGreaterThanOrEqual(0)
      expect(sample.activity).toBeLessThanOrEqual(1)
    }
  })
})
