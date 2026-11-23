/**
 * F13 — Tests de la carte activité quotidienne (phase 2).
 *
 * Sous jsdom les tokens CSS ne sont pas résolus : on n'assert jamais sur des
 * couleurs. `ResponsiveContainer` a besoin d'une taille réelle pour rendre le
 * SVG : on remplace ici le stub inerte du setup par un ResizeObserver qui
 * déclenche une entrée 800×224 (le fichier de test est isolé, pas d'effet sur
 * les autres suites).
 */

import { fireEvent, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'

import type { AthleteSummary } from '@/features/athletes/athleteApi'

import { DailyActivityCard } from './DailyActivityCard'

type Day = AthleteSummary['daily_activity']['days'][number]

/** 14 dates ISO ('YYYY-MM-DD'), du plus ancien au plus récent. */
function last14Dates(): string[] {
  return Array.from({ length: 14 }, (_, i) =>
    new Date(Date.now() - (13 - i) * 86_400_000).toISOString().slice(0, 10),
  )
}

function days(counts: number[], durationS = 55 * 60): Day[] {
  return last14Dates().map((date, i) => ({
    date,
    session_count: counts[i] ?? 0,
    duration_s: (counts[i] ?? 0) > 0 ? durationS : 0,
  }))
}

const VARIED = days([1, 0, 2, 0, 1, 0, 0, 3, 1, 0, 2, 0, 1, 1])

describe('DailyActivityCard', () => {
  let previousObserver: typeof ResizeObserver

  beforeAll(() => {
    // Le stub du setup est inerte (dimensions 0×0) : on le remplace par un
    // observateur qui notifie une taille réelle dès `observe`.
    previousObserver = globalThis.ResizeObserver
    class FiringResizeObserver {
      constructor(private callback: ResizeObserverCallback) {}
      observe(element: Element): void {
        this.callback(
          [
            {
              target: element,
              contentRect: { width: 800, height: 224 } as DOMRectReadOnly,
            },
          ] as unknown as ResizeObserverEntry[],
          this,
        )
      }
      unobserve(): void {}
      disconnect(): void {}
    }
    globalThis.ResizeObserver = FiringResizeObserver
  })

  afterEach(() => {
    globalThis.ResizeObserver = previousObserver
  })

  it('affiche les barres des jours actifs et l’info-bulle séances + durée au survol', async () => {
    const { container } = render(<DailyActivityCard days={VARIED} />)

    expect(screen.getByText('Activité quotidienne')).toBeInTheDocument()
    // Une barre par jour actif (Recharts saute les barres de hauteur nulle ;
    // sous jsdom on ne dessine pas non plus les tracés SVG).
    const bars = container.querySelectorAll('.recharts-bar-rectangles .recharts-bar-rectangle')
    expect(bars).toHaveLength(VARIED.filter((d) => d.session_count > 0).length)

    // Survol du jour à 3 séances (index 7, centre ≈ x=440 sur 800 px) :
    // info-bulle avec nombre de séances et durée du jour. Recharts 3 traite le
    // survol via requestAnimationFrame — `findByText` laisse le temps au raf.
    const svg = container.querySelector('svg.recharts-surface') as SVGElement
    fireEvent.mouseMove(svg, { clientX: 440, clientY: 112 })
    expect(await screen.findByText('3 séances')).toBeInTheDocument()
    expect(screen.getByText(/55 min/)).toBeInTheDocument()
  })

  it('affiche l’état vide avec action quand tous les jours sont à zéro', async () => {
    const user = userEvent.setup()
    const onCreateSession = vi.fn()
    render(<DailyActivityCard days={days(Array(14).fill(0))} onCreateSession={onCreateSession} />)

    expect(await screen.findByText('Pas encore d’activité quotidienne')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Créer une séance' }))
    expect(onCreateSession).toHaveBeenCalledTimes(1)
  })

  it('affiche un squelette en chargement', () => {
    render(<DailyActivityCard days={VARIED} loading />)
    expect(screen.getByText('Activité quotidienne')).toBeInTheDocument()
    expect(document.querySelector('[data-skeleton]')).toBeInTheDocument()
    expect(screen.queryByText('Pas encore d’activité quotidienne')).not.toBeInTheDocument()
  })
})
