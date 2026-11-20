import { act, fireEvent, screen, within } from '@testing-library/react'
import type { RouteObject } from 'react-router'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { renderWithProviders } from '@/test/render'

import { HeroSection } from './HeroSection'

const routes: RouteObject[] = [{ path: '/', element: <HeroSection /> }]

/** Nombre de plans du montage (cf. `SLIDES` dans le composant). */
const SLIDE_COUNT = 4

/**
 * jsdom n'expose pas `matchMedia` : le hook `useMediaQuery` considère alors la
 * requête comme vraie (mouvement réduit). On stubbe pour tester les deux branches.
 */
function mockReducedMotion(reduced: boolean) {
  vi.stubGlobal(
    'matchMedia',
    vi.fn().mockImplementation((query: string) => ({
      matches: reduced,
      media: query,
      addEventListener: () => {},
      removeEventListener: () => {},
    })),
  )
}

const GROUP_NAME = 'Plans du visuel d’accueil'

function dots() {
  return within(screen.getByRole('group', { name: GROUP_NAME })).getAllByRole('button')
}

describe('HeroSection (F04)', () => {
  afterEach(() => {
    vi.useRealTimers()
    vi.unstubAllGlobals()
  })

  it('les points forment un groupe de boutons cliquables avec indicateur actif', () => {
    mockReducedMotion(false)
    const { container } = renderWithProviders(routes)

    expect(dots()).toHaveLength(4)
    expect(dots()[0]).toHaveAttribute('aria-current', 'true')
    expect(dots()[1]).not.toHaveAttribute('aria-current')
    expect(dots()[2]).toHaveAccessibleName('Afficher le plan 3')

    // Clic : saut direct au plan voulu, le point actif suit.
    fireEvent.click(dots()[2])
    expect(dots()[2]).toHaveAttribute('aria-current', 'true')
    expect(dots()[0]).not.toHaveAttribute('aria-current')

    const slides = container.querySelectorAll('.hero-slide')
    expect(slides[2].classList).toContain('is-active')
    expect(slides[0].classList).not.toContain('is-active')
  })

  it('auto-défilement : après 6 s, le plan suivant devient actif', () => {
    vi.useFakeTimers()
    mockReducedMotion(false)
    const { container } = renderWithProviders(routes)
    const slides = container.querySelectorAll('.hero-slide')

    expect(slides[0].classList).toContain('is-active')

    act(() => {
      vi.advanceTimersByTime(6000)
    })
    expect(slides[1].classList).toContain('is-active')
    expect(slides[0].classList).not.toContain('is-active')
  })

  it('auto-défilement : boucle sur le premier plan après le dernier', () => {
    vi.useFakeTimers()
    mockReducedMotion(false)
    const { container } = renderWithProviders(routes)
    const slides = container.querySelectorAll('.hero-slide')

    // Un pas de 6 s par avancement : le timer suivant n'est armé qu'au
    // re-render qui suit chaque changement de plan.
    for (let i = 0; i < SLIDE_COUNT; i++) {
      act(() => {
        vi.advanceTimersByTime(6000)
      })
    }
    expect(slides[0].classList).toContain('is-active')
  })

  it('un clic sur un point réarme la fenêtre de 6 s', () => {
    vi.useFakeTimers()
    mockReducedMotion(false)
    const { container } = renderWithProviders(routes)
    const slides = container.querySelectorAll('.hero-slide')

    fireEvent.click(dots()[2])
    expect(slides[2].classList).toContain('is-active')

    // t ≈ 5,9 s après le clic : pas d'avancée (la fenêtre a repartie au clic).
    act(() => {
      vi.advanceTimersByTime(5900)
    })
    expect(slides[2].classList).toContain('is-active')

    // t ≈ 12 s après le clic : avancement normal vers le plan suivant.
    act(() => {
      vi.advanceTimersByTime(6100)
    })
    expect(slides[3].classList).toContain('is-active')
  })

  it('prefers-reduced-motion : pas d’auto-défilement, mais les clics restent fonctionnels', () => {
    vi.useFakeTimers()
    mockReducedMotion(true)
    const { container } = renderWithProviders(routes)
    const slides = container.querySelectorAll('.hero-slide')

    // Premier plan statique (état de la capture e2e Playwright).
    act(() => {
      vi.advanceTimersByTime(6000 * 10)
    })
    expect(slides[0].classList).toContain('is-active')

    fireEvent.click(dots()[1])
    expect(slides[1].classList).toContain('is-active')
    expect(slides[0].classList).not.toContain('is-active')
  })
})
