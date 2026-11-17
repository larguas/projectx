import { describe, expect, it } from 'vitest'

import { ALL_METRICS, CHANNEL_METRICS, SESSION_METRICS } from './metrics'

/**
 * Catalogue d'affichage (F11) : l'ordre et les identifiants calquent le contrat
 * attendu de la feature 09 backend — un indicateur dupliqué ou renommé casserait
 * le tableau détaillé et l'export CSV.
 */
describe('catalogue des indicateurs', () => {
  it('liste chaque indicateur une seule fois avec une précision définie', () => {
    const ids = ALL_METRICS.map((meta) => meta.id)
    expect(new Set(ids).size).toBe(ids.length)
    for (const meta of ALL_METRICS) {
      expect(meta.precision).toBeGreaterThanOrEqual(0)
    }
  })

  it('couvre les indicateurs par canal puis de niveau séance', () => {
    expect(CHANNEL_METRICS.map((meta) => meta.id)).toEqual([
      'rms',
      'mav',
      'iemg',
      'peak',
      'mean_frequency',
      'median_frequency',
      'zero_crossing',
      'waveform_length',
    ])
    expect(SESSION_METRICS.map((meta) => meta.id)).toEqual([
      'active_duration',
      'activation_ratio',
      'repetition_count',
    ])
  })
})
