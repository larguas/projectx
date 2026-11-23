import { screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'

import { renderWithProviders } from '@/test/render'

import { InsightCard } from './InsightCard'
import {
  balanceInsight,
  fatigueInsight,
  insufficientInsight,
  MOCK_MUSCLES,
  movementInsight,
  muscleInsight,
  progressInsight,
} from './fixtures'

const muscleNames = new Map(MOCK_MUSCLES.map((m) => [m.code, m.name]))

function renderCard(insight: Parameters<typeof InsightCard>[0]['insight']) {
  return renderWithProviders([
    { path: '*', element: <InsightCard insight={insight} muscleNames={muscleNames} /> },
  ])
}

describe('InsightCard — rendu par type (formes réelles feature 12)', () => {
  it('muscle : top 3 canaux avec noms du catalogue, côtés et part', () => {
    renderCard(muscleInsight())
    expect(screen.getByRole('heading', { name: 'Activité musculaire' })).toBeInTheDocument()
    expect(screen.getByText('Biceps brachial')).toBeInTheDocument()
    expect(screen.getByText('Deltoïde antérieur')).toBeInTheDocument()
    expect(screen.getByText('Muscle non déclaré')).toBeInTheDocument()
    expect(screen.getByText('Gauche')).toBeInTheDocument()
    expect(screen.getByText('Droit')).toBeInTheDocument()
    // Valeurs du backend, non recalculées.
    expect(screen.getByText(/42[.,]7/)).toBeInTheDocument()
    expect(screen.getByText(/38[.,]2 % du total du top 3/)).toBeInTheDocument()
    expect(screen.getByText('Données suffisantes')).toBeInTheDocument()
  })

  it('movement : répétitions et normes IMU', () => {
    renderCard(movementInsight())
    expect(screen.getByRole('heading', { name: 'Mouvement' })).toBeInTheDocument()
    expect(screen.getByText('Nombre de répétitions')).toBeInTheDocument()
    expect(screen.getByText('24')).toBeInTheDocument()
    expect(screen.getByText(/3[.,]42/)).toBeInTheDocument()
  })

  it('fatigue : dérive + direction, toujours « indicateur indirect »', () => {
    renderCard(fatigueInsight())
    expect(screen.getByRole('heading', { name: 'Indicateur de fatigue' })).toBeInTheDocument()
    expect(
      screen.getByText(/indirect/i),
    ).toBeInTheDocument() // résumé explicite : ce n’est pas une mesure
    expect(screen.getByText('Dérive de fréquence médiane')).toBeInTheDocument()
    expect(screen.getByText(/−0[.,]4 %/)).toBeInTheDocument()
    expect(screen.getByText('Stable')).toBeInTheDocument()
    expect(screen.getByText('Fenêtres analysées (par moitié)')).toBeInTheDocument()
  })

  it('balance : paires G/D avec écart seulement si comparable', () => {
    renderCard(balanceInsight())
    expect(screen.getByRole('heading', { name: 'Équilibre gauche/droite' })).toBeInTheDocument()
    expect(screen.getByText('Biceps brachial')).toBeInTheDocument()
    // La ligne de valeurs est découpée en nœuds séparés : matcher sur le `dd`.
    const row = screen.getByText(
      (_content, element) =>
        element?.tagName === 'DD' &&
        /Écart/.test(element.textContent ?? '') &&
        /41[.,]2/.test(element.textContent ?? ''),
    )
    expect(row).toHaveTextContent(/Gauche 41[.,]2/)
    expect(row).toHaveTextContent(/Droit 39[.,]8/)
    expect(row).toHaveTextContent(/Écart \+3[.,]2 %/)
  })

  it('balance non comparable : aucune différence chiffrée', () => {
    renderCard(balanceInsight({ data: { comparable: false, pairs: [] } }))
    expect(
      screen.getByText(/ne permet pas de comparer les deux côtés/i),
    ).toBeInTheDocument()
    expect(screen.queryByText(/Écart/)).not.toBeInTheDocument()
  })

  it('progress : niveau de comparabilité + raisons fournies par le backend', () => {
    renderCard(progressInsight())
    expect(screen.getByRole('heading', { name: /Progression vs séance précédente/ })).toBeInTheDocument()
    expect(screen.getByText('Comparabilité')).toBeInTheDocument()
    // Niveaux traduits via les libellés de comparabilité existants (feature 09).
    expect(screen.getAllByText(/identique/i).length).toBeGreaterThan(0)
    expect(screen.getByText('Même setup (même version).')).toBeInTheDocument()
  })

  it('progress sans séance précédente : message dédié', () => {
    renderCard(progressInsight({ data: { previous_session_id: null, level: null, reasons: [] } }))
    expect(
      screen.getByText(/Aucune séance analysée antérieure à comparer/i),
    ).toBeInTheDocument()
  })
})

describe('InsightCard — données insuffisantes', () => {
  it.each(['muscle', 'movement', 'fatigue', 'balance', 'progress'] as const)(
    '%s : message explicite, aucune interprétation',
    (type) => {
      renderCard(insufficientInsight(type))

      expect(screen.getByText('Données insuffisantes')).toBeInTheDocument()
      expect(
        screen.getByText(/pas assez de données pour calculer cet indicateur/i),
      ).toBeInTheDocument()
      // Aucune valeur chiffrée ni direction interprétative.
      expect(screen.queryByText(/Écart/)).not.toBeInTheDocument()
      expect(screen.queryByText(/Stable|Dérive ascendante|Dérive descendante/)).not.toBeInTheDocument()
    },
  )

  it('insufficient : les réserves du backend restent visibles', () => {
    renderCard(insufficientInsight('movement'))
    expect(
      screen.getByText(/Pas assez de fenêtres temporelles/i),
    ).toBeInTheDocument()
  })
})

describe('InsightCard — réserves (CaveatList)', () => {
  it('caveats localisés par code stable, jamais de silence', () => {
    renderCard(muscleInsight({ caveats: ['no_applicable_calibration', 'low_signal_quality'] }))
    expect(
      screen.getByText(/Aucune calibration applicable/i),
    ).toBeInTheDocument()
    expect(screen.getByText(/Qualité du signal dégradée/i)).toBeInTheDocument()
  })

  it('code inconnu : repli explicite avec le code (pas de silence)', () => {
    renderCard(fatigueInsight({ caveats: ['future_caveat_code'] }))
    expect(
      screen.getByText(/Réserve signalée par le serveur \(future_caveat_code\)/i),
    ).toBeInTheDocument()
  })

  it('sans caveats : pas de bloc réserves', () => {
    renderCard(movementInsight())
    expect(screen.queryByText(/Réserves/i)).not.toBeInTheDocument()
  })
})
