import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'

import type { QualityStream } from '../types'

import { QualityPanel } from './QualityPanel'

/** Trois niveaux de lecture : ok, dégradé (score ≥ 50), insuffisant. */
const streams: QualityStream[] = [
  { key: 'emg:1', label: 'Vastes médial — Gauche', score: 86, ok: true, alerts: [], durationS: 42 },
  {
    key: 'emg:2',
    label: 'Vastes médial — Droit',
    score: 64,
    ok: false,
    alerts: [
      {
        code: 'saturation',
        severity: 'warning',
        message: '1,8 % d’échantillons saturés',
        startS: 9,
        endS: 10.5,
      },
    ],
    durationS: 42,
  },
  {
    key: 'imu',
    label: 'IMU',
    score: 30,
    ok: false,
    alerts: [
      {
        code: 'timestamp_gap',
        severity: 'error',
        message: 'Écart de 1,2 s dans les horloges',
        startS: null,
        endS: null,
      },
    ],
    durationS: null,
  },
]

describe('QualityPanel', () => {
  it('affiche le titre et une carte par flux avec son score /100', () => {
    render(<QualityPanel quality={streams} />)

    expect(screen.getByTestId('analytics-quality')).toBeInTheDocument()
    expect(screen.getByText('Qualité du signal')).toBeInTheDocument()
    expect(screen.getByText('Vastes médial — Gauche')).toBeInTheDocument()
    expect(screen.getByText('Vastes médial — Droit')).toBeInTheDocument()
    expect(screen.getByText('IMU')).toBeInTheDocument()
    expect(screen.getByText('Score 86/100')).toBeInTheDocument()
    expect(screen.getByText('Score 64/100')).toBeInTheDocument()
    expect(screen.getByText('Score 30/100')).toBeInTheDocument()
  })

  it('applique la règle de niveau : ok, score ≥ 50, sinon insuffisant', () => {
    render(<QualityPanel quality={streams} />)

    expect(screen.getByText('Bonne qualité globale du signal.')).toBeInTheDocument()
    expect(screen.getByText('Qualité dégradée sur une partie de la séance.')).toBeInTheDocument()
    expect(
      screen.getByText('Qualité insuffisante : les indicateurs sont à interpréter avec prudence.'),
    ).toBeInTheDocument()
  })

  it('liste les alertes avec leur code et le message backend tel quel', () => {
    render(<QualityPanel quality={streams} />)

    // Deux flux ont des alertes.
    expect(screen.getAllByText('Alertes')).toHaveLength(2)
    expect(screen.getByText('saturation')).toBeInTheDocument()
    expect(screen.getByText('1,8 % d’échantillons saturés')).toBeInTheDocument()
    expect(screen.getByText('timestamp_gap')).toBeInTheDocument()
    expect(screen.getByText('Écart de 1,2 s dans les horloges')).toBeInTheDocument()
  })

  it('affiche les plages en secondes (1 décimale) seulement quand elles existent', () => {
    const { rerender } = render(<QualityPanel quality={streams} />)

    // Un seul flux a des alertes bornées → une seule section de plages.
    expect(screen.getByText('Plages problématiques')).toBeInTheDocument()
    expect(screen.getByText('9,0 s – 10,5 s')).toBeInTheDocument()

    // Sans plage bornée : pas de section.
    rerender(<QualityPanel quality={[streams[2]]} />)
    expect(screen.queryByText('Plages problématiques')).not.toBeInTheDocument()
    expect(screen.getByText('timestamp_gap')).toBeInTheDocument()
  })
})
