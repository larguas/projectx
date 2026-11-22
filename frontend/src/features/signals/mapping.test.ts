import { describe, expect, it } from 'vitest'

import {
  DEVICE_ID,
  SESSION_ID,
  malformedRawAllNull,
  malformedRawMismatchedArrays,
  malformedRawMissingAndWrongTypes,
  malformedRawNonFiniteNumbers,
  rawBackendResponse,
  rawEmptyWindow,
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

  it('raw non objet → modèle vide (jamais de crash)', () => {
    for (const raw of [null, undefined, 'signals', 42, true, []]) {
      expect(toSessionSignals(raw)).toEqual({ sessionId: '', streams: [] })
    }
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

  it('clés manquantes / mauvais types → retombées défensives, non-objets filtrés', () => {
    expect(toSessionSignals(malformedRawMissingAndWrongTypes)).toEqual({
      sessionId: '', // 42 n’est pas une chaîne
      streams: [
        {
          deviceId: '',
          dataType: '', // le stream sans type est conservé (ignoré en affichage)
          sampleRate: null, // '500' n’est pas un nombre
          units: '',
          channels: [
            {
              channel: null, // -1 n’est pas un entier ≥ 0
              label: '',
              startS: null,
              endS: null,
              nPoints: 2, // 'many' → longueur réelle après troncature
              times: [0, 1], // 'x' écarté
              min: [-10, -8],
              max: [10, 9],
            },
          ],
        },
      ],
    })
  })

  it('tableaux de longueurs différentes → troncature cohérente à la plus courte', () => {
    expect(toSessionSignals(malformedRawMismatchedArrays)).toEqual({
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
              endS: 2.5,
              nPoints: 99, // entier ≥ 0 valide : conservé malgré la troncature des séries
              times: [0, 0.5],
              min: [-10, -8],
              max: [10, 9],
            },
          ],
        },
      ],
    })
  })

  it('NaN/Infinity → écartés des tableaux, null pour les champs scalaires', () => {
    expect(toSessionSignals(malformedRawNonFiniteNumbers)).toEqual({
      sessionId: SESSION_ID,
      streams: [
        {
          deviceId: DEVICE_ID,
          dataType: 'emg_raw',
          sampleRate: null, // NaN
          units: 'raw',
          channels: [
            {
              channel: 1,
              label: 'ch_01',
              startS: null, // Infinity
              endS: null, // -Infinity
              nPoints: 2,
              times: [0, 1], // NaN écarté
              min: [-10, -8],
              max: [10, 4], // Infinity écarté
            },
          ],
        },
      ],
    })
  })

  it('null partout → modèle vide sans crash', () => {
    expect(toSessionSignals(malformedRawAllNull)).toEqual({
      sessionId: '',
      streams: [
        {
          deviceId: '',
          dataType: '',
          sampleRate: null,
          units: '',
          channels: [
            {
              channel: null,
              label: '',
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

  it('renvoie des copies : muter le résultat ou la source ne se voit pas de l’autre côté', () => {
    // Muter le modèle parsé ne touche pas le JSON source.
    const source = structuredClone(rawBackendResponse)
    const parsed = toSessionSignals(source)
    const channel = parsed.streams[0].channels[0]
    channel.times.push(99)
    channel.min.push(99)
    channel.max.push(99)
    expect(source.streams[0].channels[0].times).toEqual([0, 0.5, 1, 1.5])
    expect(source.streams[0].channels[0].min).toEqual([-10, -8, -6, -4])
    expect(source.streams[0].channels[0].max).toEqual([10, 8, 6, 4])

    // Muter le JSON source ne touche pas le modèle déjà parsé.
    const source2 = structuredClone(rawBackendResponse)
    const parsed2 = toSessionSignals(source2)
    source2.streams[0].channels[0].times.push(99)
    expect(parsed2.streams[0].channels[0].times).toEqual([0, 0.5, 1, 1.5])
  })
})
