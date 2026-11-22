/**
 * F12 — Fixtures de test du visualiseur de signaux.
 *
 * Deux familles :
 * - modèles **typés** (`types.ts`) : `makeSignalChannel` / `makeSessionSignals`,
 *   valeurs connues (times espacés 0,5 s, min/max bornés) pour les tests de
 *   hooks et de composants ;
 * - réponses **brutes non typées** (forme exacte de l'endpoint untypé du schéma
 *   généré) pour les tests de `mapping.ts`, + variantes malformées.
 *
 * L'endpoint est déjà opérationnel : pas de marqueur `// MOCK(backend-NN)`.
 */

import type { SessionSignals, SignalChannelSeries, SignalStream } from './types'

/** Identifiants connus (séance et capteur de démonstration du backend local). */
export const SESSION_ID = '95e16600-0ca5-49de-89e8-53be203ac5fb'
export const DEVICE_ID = '50fe46c2-21b6-48a2-9a90-670ca74b73e0'

interface MakeSignalChannelOptions {
  channel?: number | null
  label?: string
  startS?: number | null
  endS?: number | null
  nPoints?: number
  times?: number[]
  min?: number[]
  max?: number[]
}

/**
 * Série décimée de canal à valeurs connues : par défaut, times espacés de 0,5 s
 * et min/max bornés. En surchargeant `times`, surcharger aussi `min`/`max` pour
 * conserver des longueurs cohérentes.
 */
export function makeSignalChannel(overrides: MakeSignalChannelOptions = {}): SignalChannelSeries {
  const times = overrides.times ?? [0, 0.5, 1, 1.5]
  return {
    channel: overrides.channel ?? 1,
    label: overrides.label ?? 'ch_01',
    startS: overrides.startS ?? 0,
    endS: overrides.endS ?? (times.length > 0 ? times[times.length - 1] : null),
    nPoints: overrides.nPoints ?? times.length,
    times,
    min: overrides.min ?? times.map((t) => -10 + t),
    max: overrides.max ?? times.map((t) => 10 - t),
  }
}

interface MakeSessionSignalsOptions {
  sessionId?: string
  deviceId?: string
  /** Canaux du flux EMG (défaut : 2 canaux `ch_01`/`ch_02`). */
  emgChannels?: SignalChannelSeries[]
  /** Ajoute un flux IMU (`channel: null`, sans numéro de canal de séance). */
  withImu?: boolean
}

/** Séance à un flux EMG (2 canaux par défaut) et, optionnellement, un flux IMU. */
export function makeSessionSignals(overrides: MakeSessionSignalsOptions = {}): SessionSignals {
  const emgChannels = overrides.emgChannels ?? [
    makeSignalChannel({ channel: 1, label: 'ch_01' }),
    makeSignalChannel({ channel: 2, label: 'ch_02', min: [-6, -5, -3, -2], max: [6, 5, 3, 2] }),
  ]
  const deviceId = overrides.deviceId ?? DEVICE_ID
  const streams: SignalStream[] = [
    { deviceId, dataType: 'emg_raw', sampleRate: 500, units: 'raw', channels: emgChannels },
  ]
  if (overrides.withImu) {
    streams.push({
      deviceId,
      dataType: 'imu',
      sampleRate: 100,
      units: 'g',
      channels: [makeSignalChannel({ channel: null, label: 'imu' })],
    })
  }
  return { sessionId: overrides.sessionId ?? SESSION_ID, streams }
}

/** Réponse brute — forme exacte de `GET /sessions/{id}/signals/` (EMG + IMU). */
export const rawBackendResponse = {
  session_id: SESSION_ID,
  streams: [
    {
      device_id: DEVICE_ID,
      data_type: 'emg_raw',
      sample_rate: 500,
      units: 'raw',
      channels: [
        {
          channel: 1,
          label: 'ch_01',
          start_s: 0,
          end_s: 1.5,
          n_points: 4,
          times: [0, 0.5, 1, 1.5],
          min: [-10, -8, -6, -4],
          max: [10, 8, 6, 4],
        },
        {
          channel: 2,
          label: 'ch_02',
          start_s: 0,
          end_s: 1.5,
          n_points: 4,
          times: [0, 0.5, 1, 1.5],
          min: [-6, -5, -3, -2],
          max: [6, 5, 3, 2],
        },
      ],
    },
    {
      device_id: DEVICE_ID,
      data_type: 'imu',
      sample_rate: 100,
      units: 'g',
      channels: [
        {
          // Flux IMU : pas de numéro de canal de séance.
          channel: null,
          label: 'imu',
          start_s: 0,
          end_s: 1.5,
          n_points: 4,
          times: [0, 0.5, 1, 1.5],
          min: [-0.2, -0.15, -0.1, -0.05],
          max: [0.2, 0.15, 0.1, 0.05],
        },
      ],
    },
  ],
}

/** Fenêtre vide (bornes hors séance) : `start_s`/`end_s` à `null`, tableaux vides. */
export const rawEmptyWindow = {
  session_id: SESSION_ID,
  streams: [
    {
      device_id: DEVICE_ID,
      data_type: 'emg_raw',
      sample_rate: 500,
      units: 'raw',
      channels: [
        {
          channel: 1,
          label: 'ch_01',
          start_s: null,
          end_s: null,
          n_points: 0,
          times: [],
          min: [],
          max: [],
        },
      ],
    },
  ],
}

/**
 * Réponse brute d'une fenêtre : un canal EMG dont les valeurs encodent la borne
 * basse (payloads distinguables pour tester l'annulation / le cache). Contre-partie
 * brute de `windowPayload` (modèle typé) dans `useSignalWindow.test.tsx`.
 */
export function makeRawWindowResponse(startS: number) {
  return {
    session_id: SESSION_ID,
    streams: [
      {
        device_id: DEVICE_ID,
        data_type: 'emg_raw',
        sample_rate: 500,
        units: 'raw',
        channels: [
          {
            channel: 1,
            label: 'ch_01',
            start_s: startS,
            end_s: startS + 10,
            n_points: 1,
            times: [startS],
            min: [startS * 100],
            max: [startS * 100 + 1],
          },
        ],
      },
    ],
  }
}

/** Clés manquantes et mauvais types : chaînes au lieu de nombres, canaux négatifs. */
export const malformedRawMissingAndWrongTypes = {
  session_id: 42, // pas une chaîne → ''
  streams: [
    {
      device_id: null, // → ''
      data_type: 7, // pas une chaîne → '' (le stream est conservé)
      sample_rate: '500', // string au lieu de number → null
      units: 3.14, // → ''
      channels: [
        {
          channel: -1, // négatif → null
          label: 9, // → ''
          start_s: 'soon', // → null
          end_s: undefined, // absente → null
          n_points: 'many', // → longueur réelle après troncature (2)
          times: [0, 'x', 1], // 'x' écarté → 2 valeurs
          min: [-10, -8],
          max: [10, 9],
        },
        null, // non-objet → filtré
      ],
    },
    'not-a-stream', // non-objet → filtré
  ],
}

/** Tableaux de longueurs différentes : troncature cohérente à la plus courte (2). */
export const malformedRawMismatchedArrays = {
  session_id: SESSION_ID,
  streams: [
    {
      device_id: DEVICE_ID,
      data_type: 'emg_raw',
      sample_rate: 500,
      units: 'raw',
      channels: [
        {
          channel: 1,
          label: 'ch_01',
          start_s: 0,
          end_s: 2.5,
          n_points: 99, // entier ≥ 0 valide : conservé (les séries sont tronquées à 2)
          times: [0, 0.5, 1],
          min: [-10, -8],
          max: [10, 9],
        },
      ],
    },
  ],
}

/** NaN/Infinity : écartés des tableaux, `null` pour les champs scalaires. */
export const malformedRawNonFiniteNumbers = {
  session_id: SESSION_ID,
  streams: [
    {
      device_id: DEVICE_ID,
      data_type: 'emg_raw',
      sample_rate: NaN, // → null
      units: 'raw',
      channels: [
        {
          channel: 1,
          label: 'ch_01',
          start_s: Infinity, // → null
          end_s: -Infinity, // → null
          n_points: NaN, // → longueur réelle après troncature (2)
          times: [0, NaN, 1], // NaN écarté
          min: [-10, -8, -6],
          max: [10, Infinity, 4], // Infinity écarté
        },
      ],
    },
  ],
}

/** `null` partout : modèle vide sans crash. */
export const malformedRawAllNull = {
  session_id: null,
  streams: [
    {
      device_id: null,
      data_type: null,
      sample_rate: null,
      units: null,
      channels: [
        {
          channel: null,
          label: null,
          start_s: null,
          end_s: null,
          n_points: null,
          times: null,
          min: null,
          max: null,
        },
      ],
    },
  ],
}
