/**
 * F13 — Tests des micro-graphiques des cartes statistiques.
 *
 * Les graphiques portent à la fois la structure et une info-bulle au survol :
 * on n'assert jamais sur les couleurs ou les pixels, mais sur la structure et
 * l'ordre des éléments.
 */

import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'

import {
  DayBars,
  DurationArea,
  GroupBars,
  MiniSparkline,
  RingProgress,
  SessionDuration,
  WeightArea,
  WindowComparison,
} from './statVisuals'

const day = (date: string, session_count: number, duration_s: number) => ({
  date,
  session_count,
  duration_s,
})

describe('DayBars', () => {
  it('rend une barre par jour, avec une info-bulle accessible par jour', () => {
    const { container } = render(
      <DayBars
        days={[
          day('2026-11-20', 1, 600),
          day('2026-11-21', 0, 0),
          day('2026-11-22', 3, 1800),
          day('2026-11-23', 2, 900),
        ]}
      />,
    )
    // Chaque colonne (jour) est focalisable et porte son info-bulle au survol
    // ou à la tabulation.
    const wrappers = container.querySelectorAll('button')
    expect(wrappers).toHaveLength(4)
  })

  it('rend rien quand la série est vide', () => {
    const { container } = render(<DayBars days={[]} />)
    expect(container.querySelectorAll('button')).toHaveLength(0)
  })
})

describe('WindowComparison', () => {
  it('rend les deux étiquettes et les deux barres comparatives', () => {
    render(
      <WindowComparison
        current={14}
        previous={6}
        currentLabel="Période actuelle"
        previousLabel="Période précédente"
        currentCaption="30 derniers jours"
        previousCaption="30 jours précédents"
      />,
    )
    expect(screen.getByText('Période actuelle')).toBeInTheDocument()
    expect(screen.getByText('Période précédente')).toBeInTheDocument()
  })
})

describe('DurationArea', () => {
  it('rend un SVG, sans aire remplie quand tout est à zéro', () => {
    const { container } = render(
      <DurationArea days={[day('2026-11-20', 0, 0), day('2026-11-21', 0, 0)]} />,
    )
    const svg = container.querySelector('svg')
    expect(svg).toBeInTheDocument()
    // Ligne visible mais aucun remplissage sous cet état.
    expect(container.querySelector('path[fill^="url"]')).toBeNull()
    expect(container.querySelectorAll('path')).toHaveLength(1)
  })

  it('remplit l’aire quand des durées existent', () => {
    const { container } = render(
      <DurationArea
        days={[day('2026-11-20', 1, 120), day('2026-11-21', 1, 300), day('2026-11-22', 1, 60)]}
      />,
    )
    expect(container.querySelector('path[fill^="url"]')).toBeInTheDocument()
  })

  it('ne rend ni bouton ni SVG quand aucune donnée n’existe', () => {
    const { container } = render(<DurationArea days={[]} />)
    expect(container.querySelector('button')).toBeNull()
    expect(container.querySelector('svg')).toBeNull()
  })
})

describe('RingProgress', () => {
  it('rend une piste toujours et une progression quand la fraction est > 0', () => {
    const { container } = render(<RingProgress fraction={0.5} count={2} total={4} />)
    const svg = container.querySelector('svg')
    expect(svg).toBeInTheDocument()
    expect(container.querySelectorAll('circle')).toHaveLength(2)
  })

  it('rend une piste vide quand la fraction est nulle', () => {
    const { container } = render(<RingProgress fraction={0} count={0} total={4} />)
    expect(container.querySelectorAll('circle')).toHaveLength(1)
  })
})

describe('GroupBars', () => {
  it('rend un nom + valeur µV par groupe', () => {
    render(
      <GroupBars
        groups={[
          { name: 'Cuisse', value: 46.8, session_count: 12 },
          { name: 'Bras', value: 12.3, session_count: 5 },
        ]}
      />,
    )
    expect(screen.getByText('Cuisse')).toBeInTheDocument()
    expect(screen.getByText('Bras')).toBeInTheDocument()
    expect(screen.getByText('46,8 µV')).toBeInTheDocument()
  })
})

describe('MiniSparkline', () => {
  it('rend un SVG quand la série a au moins deux points', () => {
    const { container } = render(
      <MiniSparkline
        points={[
          { date: '2026-11-18', value: 10 },
          { date: '2026-11-19', value: 12 },
          { date: '2026-11-20', value: 18 },
          { date: '2026-11-21', value: 15 },
        ]}
      />,
    )
    expect(container.querySelector('svg')).toBeInTheDocument()
  })

  it('rend un conteneur vide quand la série est trop courte', () => {
    const { container } = render(<MiniSparkline points={[{ date: '2026-11-18', value: 10 }]} />)
    expect(container.querySelector('svg')).toBeNull()
  })
})

describe('SessionDuration', () => {
  const start = '2026-11-25T18:37:00.000Z'
  const end = '2026-11-25T19:19:00.000Z'

  it('rend le libellé, la durée et une piste ; pas de bouton sans donnée', () => {
    const { container } = render(<SessionDuration seconds={null} startAt={null} endAt={null} />)
    expect(screen.getByText('Durée de la séance')).toBeInTheDocument()
    expect(screen.getByText('—')).toBeInTheDocument()
    expect(container.querySelector('button')).toBeNull()
    expect(container.querySelector('[class*="bg-muted"]')).toBeInTheDocument()
  })

  it('rend une piste remplie à hauteur proportionnelle, avec une chip au focus', () => {
    const { container } = render(
      <SessionDuration seconds={42 * 60} startAt={start} endAt={end} maxSeconds={120 * 60} />,
    )
    const button = container.querySelector('button') as HTMLButtonElement
    expect(button).toBeInTheDocument()
    expect(button.textContent).toContain('Durée de la séance')
    expect(button.textContent).toContain('42 min')
    // Piste remplie à hauteur proportionnelle (42 min / 120 min → 35 %).
    const fill = container.querySelector('[aria-hidden="true"][style*="width"]') as HTMLElement
    expect(fill.style.width).toBe('35%')
    // Chip indisponible au repos…
    expect(container.querySelector('.pointer-events-none')).toBeNull()
    // …et disponible à la tabulation.
    fireEvent.focus(button)
    const chip = container.querySelector('.pointer-events-none') as HTMLElement
    expect(chip.textContent).toContain('42 min')
    expect(chip.textContent).toContain('18:37 → 19:19')
  })

  it('affiche les avertissements de la séance dans la chip', () => {
    const { container } = render(
      <SessionDuration
        seconds={42 * 60}
        startAt={start}
        endAt={end}
        maxSeconds={120 * 60}
        warningsCount={2}
      />,
    )
    fireEvent.focus(container.querySelector('button') as HTMLButtonElement)
    const chip = container.querySelector('.pointer-events-none') as HTMLElement
    expect(chip.textContent).toContain('2 avertissements')
  })

  it('ne remplit rien quand la durée est inconnue', () => {
    const { container } = render(
      <SessionDuration seconds={null} startAt={start} endAt={end} maxSeconds={120 * 60} />,
    )
    const button = container.querySelector('button') as HTMLButtonElement
    expect(button.textContent).toContain('Durée inconnue')
    expect(container.querySelector('[style*="width"]')).toBeNull()
  })
})

describe('WeightArea', () => {
  const point = (date: string, weight_kg: number) => ({ date, weight_kg })

  it('trace une aire et résume la série dans le label accessible', () => {
    const { container } = render(
      <WeightArea
        points={[point('2026-11-17', 79.0), point('2026-11-24', 78.7), point('2026-12-01', 78.4)]}
      />,
    )
    expect(container.querySelectorAll('button')).toHaveLength(1)
    expect(container.querySelector('path[fill^="url"]')).toBeInTheDocument()
    // Résumé sans survol : nombre de pesées + dernière valeur (série chronologique).
    const button = container.querySelector('button') as HTMLButtonElement
    expect(button.getAttribute('aria-label')).toContain('3 pesées')
    expect(button.getAttribute('aria-label')).toContain('78,4 kg')
  })

  it('affiche date et masse au survol (chip), la dernière pesée au focus', () => {
    const { container } = render(
      <WeightArea points={[point('2026-11-24', 78.7), point('2026-12-01', 78.4)]} />,
    )
    const button = container.querySelector('button') as HTMLButtonElement
    // Chip indisponible au repos…
    expect(container.querySelector('.pointer-events-none')).toBeNull()
    // …et disponible à la tabulation (le focus vise la pesée la plus récente).
    fireEvent.focus(button)
    const chip = container.querySelector('.pointer-events-none') as HTMLElement
    expect(chip.textContent).toContain('78,4 kg')
    expect(chip.textContent).toContain('1 déc. 2026')
  })

  it('trace une pesée unique en ligne pleine largeur', () => {
    const { container } = render(<WeightArea points={[point('2026-12-01', 78.4)]} />)
    expect(container.querySelector('svg')).toBeInTheDocument()
    expect(container.querySelector('path[fill^="url"]')).toBeInTheDocument()
  })

  it('ne rend rien quand la série est vide', () => {
    const { container } = render(<WeightArea points={[]} />)
    expect(container.querySelector('button')).toBeNull()
    expect(container.querySelector('svg')).toBeNull()
  })
})
