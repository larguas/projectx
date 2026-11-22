import { describe, expect, it } from 'vitest'

import {
  DEVICE_ID,
  rawBackendResponse,
  rawEmptyWindow,
  rawNonFinitePoints,
  rawNullUnits,
  SESSION_ID,
} from './fixtures'
import { toSessionSignals } from './mapping'

describe('toSessionSignals (F12)', () => {
  it('réponse bien formée → modèle exact (EMG + IMU, channel null pour l’IMU)', () => {
    expect(toSessionSignals(rawBackendResponse)).toEqual({
      sessionId: SESSION_ID,
      streams: [
        {
          deviceId: DEVICE_ID,
          dataType: 'emg_raw',
          sampleRate: 500,
          units: 'raw',
          channels: [
            {
              channel: 1,
              label: 'ch_01',
              startS: 0,
              endS: 1.5,
              nPoints: 4,
              times: [0, 0.5, 1, 1.5],
              min: [-10, -8, -6, -4],
              max: [10, 8, 6, 4],
            },
            {
              channel: 2,
              label: 'ch_02',
              startS: 0,
              endS: 1.5,
              nPoints: 4,
              times: [0, 0.5, 1, 1.5],
              min: [-6, -5, -3, -2],
              max: [6, 5, 3, 2],
            },
          ],
        },
        {
          deviceId: DEVICE_ID,
          dataType: 'imu',
          sampleRate: 100,
          units: 'g',
          channels: [
            {
              // Contrat : flux IMU sans numéro de canal de séance.
              channel: null,
              label: 'imu',
              startS: 0,
              endS: 1.5,
              nPoints: 4,
              times: [0, 0.5, 1, 1.5],
              min: [-0.2, -0.15, -0.1, -0.05],
              max: [0.2, 0.15, 0.1, 0.05],
            },
          ],
        },
      ],
    })
  })

  it('fenêtre vide : bornes null et tableaux vides (rien n’est inventé)', () => {
    expect(toSessionSignals(rawEmptyWindow)).toEqual({
      sessionId: SESSION_ID,
      streams: [
        {
          deviceId: DEVICE_ID,
          dataType: 'emg_raw',
          sampleRate: 500,
          units: 'raw',
          channels: [
            {
              channel: 1,
              label: 'ch_01',
              startS: null,
              endS: null,
              nPoints: 0,
              times: [],
              min: [],
              max: [],
            },
          ],
        },
      ],
    })
  })

  it('contrat : points non finis (null dans min/max) → NaN à l’indice, alignement conservé', () => {
    const parsed = toSessionSignals(rawNonFinitePoints)
    const channel = parsed.streams[0].channels[0]
    // Les longueurs restent alignées sur `times` (rien n’est écarté ni tronqué).
    expect(channel.times).toEqual([0, 0.5, 1, 1.5])
    expect(channel.min).toHaveLength(4)
    expect(channel.max).toHaveLength(4)
    // Les points non finis sont `NaN` (non tracés), les autres conservés.
    expect(channel.min).toEqual([-10, Number.NaN, -6, -4])
    expect(channel.min[1]).toBeNaN()
    expect(channel.max[2]).toBeNaN()
    expect(channel.min[0]).toBe(-10)
    expect(channel.max[3]).toBe(4)
  })

  it('contrat : units null → chaîne vide dans le modèle d’affichage', () => {
    const parsed = toSessionSignals(rawNullUnits)
    expect(parsed.streams[0].units).toBe('')
    expect(parsed.streams[0].channels[0].channel).toBeNull()
  })

  it('renvoie des copies : muter le résultat ou la source ne se voit pas de l’autre côté', () => {
    // Muter le modèle converti ne touche pas la réponse source.
    const source = structuredClone(rawBackendResponse)
    const parsed = toSessionSignals(source)
    const channel = parsed.streams[0].channels[0]
    channel.times.push(99)
    channel.min.push(99)
    channel.max.push(99)
    expect(source.streams[0].channels[0].times).toEqual([0, 0.5, 1, 1.5])
    expect(source.streams[0].channels[0].min).toEqual([-10, -8, -6, -4])
    expect(source.streams[0].channels[0].max).toEqual([10, 8, 6, 4])

    // Muter la réponse source ne touche pas le modèle déjà converti.
    const source2 = structuredClone(rawBackendResponse)
    const parsed2 = toSessionSignals(source2)
    source2.streams[0].channels[0].times.push(99)
    expect(parsed2.streams[0].channels[0].times).toEqual([0, 0.5, 1, 1.5])
  })
})
