/**
 * F14 — Tests du bandeau de comparaison : les CINQ niveaux de comparabilité.
 *
 * Contrat d'affichage (spec §8.5) : le niveau, les raisons et les réserves
 * viennent du backend ; `different` / `unknown` n'obtiennent JAMAIS d'écart
 * chiffré — seulement l'explication et ce qui permettrait de comparer. Les
 * valeurs côte à côte sont des moyennes de fenêtre calculées côté serveur.
 */

import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'

import type { ComparabilityLevel } from '@/components/ComparabilityBadge'

import { comparabilityFixture } from '../fixtures'
import { toComparabilityView, type SideBySideRow } from '../mapping'
import { ComparisonSummary } from './ComparisonSummary'

/** Libellé du badge par niveau (i18n fr forcée en test). */
const BADGE_BY_LEVEL: Record<ComparabilityLevel, string> = {
  identical: 'Identique',
  equivalent: 'Équivalente',
  approximate: 'Approximative',
  different: 'Différente',
  unknown: 'Inconnue',
}

/** Lignes côte à côte (moyennes de fenêtre des deux runs, calculées backend). */
const ROWS: SideBySideRow[] = [
  { channelId: 1, valueA: 400, valueB: 420 },
  { channelId: 2, valueA: 350.5, valueB: 348 },
]

const LABELS_A = new Map<number, string>([
  [1, 'Vastus latéral — Gauche'],
  [2, 'Deltoïde antérieur — Droit'],
])
const LABELS_B = new Map<number, string>([
  [1, 'Vastus latéral — Gauche'],
  [2, 'Deltoïde antérieur — Droit'],
])

function renderSummary(level: ComparabilityLevel, options: { calibrated?: boolean } = {}) {
  const view = toComparabilityView(comparabilityFixture(level, options))
  return render(
    <ComparisonSummary
      view={view}
      isPending={false}
      isError={false}
      onRetry={() => undefined}
      rows={ROWS}
      noRun={false}
      runsError={false}
      labelsA={LABELS_A}
      labelsB={LABELS_B}
      metricId="rms"
    />,
  )
}

describe('ComparisonSummary — les cinq niveaux de comparabilité', () => {
  it.each(Object.keys(BADGE_BY_LEVEL).map((level) => level as ComparabilityLevel))(
    'niveau %s : badge, raisons du backend et réserves systématiques',
    (level) => {
      renderSummary(level)

      // Badge de niveau (libellé i18n) + container tracé pour les captures.
      expect(screen.getByText(BADGE_BY_LEVEL[level])).toBeInTheDocument()
      expect(document.querySelector(`[data-level="${level}"]`)).not.toBeNull()

      // Raisons lues du backend, jamais recalculées.
      const reasons = (comparabilityFixture(level).setup_comparison as { reasons: string[] })
        .reasons
      for (const reason of reasons) {
        expect(screen.getByText(reason)).toBeInTheDocument()
      }

      // Réserves : le bandeau « Réserves de lecture » n'apparaît que si le
      // backend renvoie au moins un caveat (CaveatList vide = masqué).
      const hasCaveats = toComparabilityView(comparabilityFixture(level)).caveats.length > 0
      if (hasCaveats) {
        expect(screen.getByText('Réserves de lecture')).toBeInTheDocument()
      } else {
        expect(screen.queryByText('Réserves de lecture')).toBeNull()
      }
    },
  )

  it('réserves du backend toujours présentées quand elles existent (identical)', () => {
    renderSummary('identical')
    expect(screen.getByText('Réserves de lecture')).toBeInTheDocument()
    expect(screen.getByText(/Séance A : aucune calibration applicable/)).toBeInTheDocument()
    expect(screen.getByText(/Séance B : aucune calibration applicable/)).toBeInTheDocument()
  })

  it('niveau équivalent sans caveats backend : pas de bandeau inventé', () => {
    renderSummary('equivalent')
    expect(screen.queryByText('Réserves de lecture')).toBeNull()
  })

  it.each(['identical', 'equivalent', 'approximate'].map((level) => level as ComparabilityLevel))(
    'niveau %s : indicateurs côte à côte AVEC écart chiffré',
    (level) => {
      renderSummary(level)

      // Tableau des indicateurs : libellés de canaux + valeurs brutes des deux séances.
      expect(screen.getByRole('heading', { name: 'Indicateurs côte à côte' })).toBeInTheDocument()
      expect(screen.getByText('Vastus latéral — Gauche')).toBeInTheDocument()
      expect(screen.getByText('400')).toBeInTheDocument()
      expect(screen.getByText('420')).toBeInTheDocument()

      // Écart (B − A) : +20 sur le canal 1, −2,5 sur le canal 2 (précision 1).
      expect(screen.getByText('+20 µV')).toBeInTheDocument()
      expect(screen.getByText('-2,5 µV')).toBeInTheDocument()

      // Libellé scientifique imposé : activité mesurée, jamais « force ».
      expect(
        screen.getByText(
          'Activité mesurée dans ces conditions — pas une mesure de force ni de performance.',
        ),
      ).toBeInTheDocument()
    },
  )

  it.each(['different', 'unknown'].map((level) => level as ComparabilityLevel))(
    'niveau %s : AUCUNE différence chiffrée, seulement explication et réserves',
    (level) => {
      renderSummary(level)

      // Carte d'explication à la place du tableau.
      expect(screen.getByRole('heading', { name: 'Comparaison non fiable' })).toBeInTheDocument()
      expect(screen.getByText(/ne permettent pas d’afficher un écart chiffré/)).toBeInTheDocument()
      expect(screen.getByText(/Pour rendre ces séances comparables/)).toBeInTheDocument()

      // Ni tableau, ni valeur, ni écart : rien de chiffré.
      expect(screen.queryByRole('heading', { name: 'Indicateurs côte à côte' })).toBeNull()
      expect(screen.queryByText('+20 µV')).toBeNull()
      expect(screen.queryByText('400')).toBeNull()
      expect(screen.queryByText('420')).toBeNull()
    },
  )

  it('niveau unknown (fixture sans caveats) : l’explication reste présente', () => {
    // La fixture `different` n'a pas de caveats : le bandeau ne doit pas
    // disparaître pour autant — le niveau inconnu interdit toujours l'écart.
    renderSummary('different')
    expect(screen.getByRole('heading', { name: 'Comparaison non fiable' })).toBeInTheDocument()
  })

  it('séance sans run réussi : état vide honnête (pas d’erreur, pas de données inventées)', () => {
    const view = toComparabilityView(comparabilityFixture('identical'))
    render(
      <ComparisonSummary
        view={view}
        isPending={false}
        isError={false}
        onRetry={() => undefined}
        rows={null}
        noRun
        runsError={false}
        labelsA={LABELS_A}
        labelsB={LABELS_B}
        metricId="rms"
      />,
    )

    expect(screen.getByText('Aucune analyse disponible')).toBeInTheDocument()
    expect(screen.getByText(/n’a pas de run d’analyse réussi/)).toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: 'Indicateurs côte à côte' })).toBeNull()
  })

  it('échec de requête : état d’erreur + « Réessayer »', () => {
    render(
      <ComparisonSummary
        view={undefined}
        isPending={false}
        isError
        onRetry={() => undefined}
        rows={null}
        noRun={false}
        runsError={false}
        labelsA={LABELS_A}
        labelsB={LABELS_B}
        metricId="rms"
      />,
    )

    expect(screen.getByRole('alert')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Réessayer' })).toBeInTheDocument()
  })

  it('chargement : squelettes (jamais de données partielles)', () => {
    const { container } = render(
      <ComparisonSummary
        view={undefined}
        isPending
        isError={false}
        onRetry={() => undefined}
        rows={null}
        noRun={false}
        runsError={false}
        labelsA={LABELS_A}
        labelsB={LABELS_B}
        metricId="rms"
      />,
    )

    expect(container.querySelector('[data-skeleton]')).not.toBeNull()
  })
})
