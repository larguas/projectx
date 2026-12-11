/**
 * F13 — Tests de la carte heatmap annuelle.
 *
 * Sous jsdom les tokens CSS ne sont pas résolus : on n'assert jamais sur des
 * couleurs. Dates fixes (janv.–mars 2026) pour un rendu déterministe des
 * libellés de mois et du survol.
 */

import { fireEvent, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'

import type { AthleteSummary } from '@/features/athletes/athleteApi'

import { ActivityHeatmapCard } from './ActivityHeatmapCard'

type Day = AthleteSummary['heatmap']['days'][number]

/** `count` jours consécutifs à partir d'une date fixe (UTC), comptes selon `pattern`. */
function fixedDays(startIso: string, count: number, pattern: number[]): Day[] {
  const start = Date.parse(`${startIso}T00:00:00Z`)
  return Array.from({ length: count }, (_, i) => {
    const date = new Date(start + i * 86_400_000).toISOString().slice(0, 10)
    const sessionCount = pattern[i % pattern.length] ?? 0
    return { date, session_count: sessionCount, duration_s: sessionCount * 55 * 60 }
  })
}

// 2026-01-01 (jeudi) → 90 jours (janv./févr./mars) ; motif : 8 séances et
// 5 jours actifs par cycle de 10 jours → 72 séances et 45 jours actifs au total.
const DAYS = fixedDays('2026-01-01', 90, [1, 0, 2, 0, 1, 0, 0, 3, 0, 1])

describe('ActivityHeatmapCard', () => {
  it('affiche la grille, les libellés de mois et la synthèse de l’année', () => {
    const { container } = render(<ActivityHeatmapCard days={DAYS} />)

    expect(screen.getByText('Activité annuelle')).toBeInTheDocument()
    // 90 jours depuis un jeudi : 3 cases de rembourrage → 93 cases → 14 colonnes.
    const grid = screen.getByRole('img')
    expect(grid.querySelectorAll(':scope > div')).toHaveLength(14 * 7)
    // Résumé accessible (la ligne d'inspection visuelle est masquée aux lecteurs).
    expect(grid.getAttribute('aria-label')).toContain('72 séances')
    expect(grid.getAttribute('aria-label')).toContain('45 jours actifs')
    // Libellés de mois (Intl fr) : la fenêtre couvre janvier → mars 2026.
    expect(screen.getByText('janv.')).toBeInTheDocument()
    expect(screen.getByText('févr.')).toBeInTheDocument()
    expect(screen.getByText('mars')).toBeInTheDocument()
    // Échelle des niveaux (Moins → Plus) + synthèse par défaut sous la grille.
    expect(screen.getByText('Moins')).toBeInTheDocument()
    expect(screen.getByText('Plus')).toBeInTheDocument()
    expect(container.textContent).toContain('72 séances sur l’année')
  })

  it('au survol d’une case, la ligne d’inspection affiche date, séances et durée', async () => {
    render(<ActivityHeatmapCard days={DAYS} />)

    // 2026-01-01 est un jeudi : 3 cases de rembourrage avant lui ; la case du
    // 2026-01-08 (3 séances — index 7 du motif) est la 11e de la grille (ordre
    // DOM : semaines à la suite, lundi → dimanche).
    const cells = screen.getByRole('img').querySelectorAll(':scope > div')
    const cell = cells[10]
    expect(cell).toBeTruthy()
    fireEvent.mouseEnter(cell as Element)

    // Date + séances + durée sur la même ligne (3 × 55 min = 165 min → « 2 h 45 »).
    expect(await screen.findByText(/8 janv\. 2026 · 3 séances · Durée: 2 h 45/)).toBeInTheDocument()
    // La synthèse de l'année cède la place au détail du jour.
    expect(screen.queryByText(/72 séances sur l’année/)).not.toBeInTheDocument()
  })

  it('traite un « tous zéros » comme vide avec son action', async () => {
    const user = userEvent.setup()
    const onCreateSession = vi.fn()
    render(
      <ActivityHeatmapCard
        days={fixedDays('2026-01-01', 90, [0])}
        onCreateSession={onCreateSession}
      />,
    )

    expect(await screen.findByText('Pas encore d’activité annuelle')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Créer une séance' }))
    expect(onCreateSession).toHaveBeenCalledTimes(1)
  })

  it('affiche un squelette en chargement', () => {
    render(<ActivityHeatmapCard days={DAYS} loading />)
    expect(screen.getByText('Activité annuelle')).toBeInTheDocument()
    expect(document.querySelector('[data-skeleton]')).toBeInTheDocument()
    expect(screen.queryByText('Pas encore d’activité annuelle')).not.toBeInTheDocument()
  })

  it('affiche l’état erreur avec « Réessayer »', async () => {
    const user = userEvent.setup()
    const onRetry = vi.fn()
    render(<ActivityHeatmapCard days={DAYS} isError onRetry={onRetry} />)

    await user.click(screen.getByRole('button', { name: /Réessayer/ }))
    expect(onRetry).toHaveBeenCalledTimes(1)
  })
})
