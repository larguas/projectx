/**
 * // MOCK(backend-09) — Fixtures des endpoints d'analyse (feature 09).
 *
 * Aucune séance de démonstration n'a encore de run d'analyse (le simulateur F07/F08
 * n'est pas implémenté) : ces fixtures, typées contre le schéma généré, alimentent
 * les tests MSW. Elles ne doivent JAMAIS être présentées comme des données réelles.
 * À retirer dès que le backend produit des runs sur les séances de démo.
 */

import type { AnalysisRun, AnalyticsResult, SessionAnalytics } from './types'

/** Ids stables des runs de démonstration (lisibles dans les logs de test). */
export const PINNED_RUN_ID = 'f09a0001-1111-4111-8111-111111111101'
export const SUCCEEDED_RUN_ID = 'f09a0002-2222-4222-8222-222222222202'
export const FAILED_RUN_ID = 'f09a0003-3333-4333-8333-333333333303'
export const PENDING_RUN_ID = 'f09a0004-4444-4444-8444-444444444404'

const ALGORITHM_VERSION = '09.1.0'
const CREATED_AT = '2026-11-20T08:45:00Z'

/** Id de résultat déterministe (format UUID, index local au run). */
function resultId(index: number): string {
  return `09f1${String(index).padStart(4, '0')}-aaaa-4bbb-8ccc-ddeeff000000`
}

/** Alerte de qualité (forme exacte du rapport moteur, plages en indices d'échantillons). */
interface FixtureQualityAlert {
  code: string
  message: string
  severity: 'warning' | 'error'
  channel: number | null
  start_idx: number | null
  end_idx: number | null
  value: number | null
}

/** Ligne `quality_score` : un par canal EMG + un global IMU (`channel_id=null`). */
function qualityResult(
  id: string,
  channelId: number | null,
  dataType: string,
  score: number,
  alerts: FixtureQualityAlert[],
): AnalyticsResult {
  return {
    id,
    channel_id: channelId,
    metric: 'quality_score',
    scope: 'session',
    value: score,
    result: {
      score,
      ok: true,
      alerts,
      n_channels: 1,
      n_samples: channelId === null ? 4200 : 42000,
      duration_s: 42,
      data_type: dataType,
      device_id: channelId === null ? 'dev-imu-1' : 'dev-emg-1',
      checks_run: ['missing_values', 'saturation', 'timestamps'],
    },
  }
}

/**
 * // MOCK(backend-09) — Run réussi de démonstration (cœur commun, SANS caveats) :
 * 2 canaux EMG + IMU, 8 features × 2 canaux, activation × 2, repetition_count,
 * quality_score × 3 ; calibration sur UN canal seulement (le n°1 → ses amplitudes
 * sont en % MVC) ; run épinglé par défaut.
 */
function baseSucceededRun(
  sessionId: string,
  options: { id?: string; isPinned?: boolean } = {},
): AnalysisRun {
  let index = 0
  const nextId = () => resultId(++index)

  const windowFeature = (
    channelId: number,
    metric: string,
    value: number | null,
  ): AnalyticsResult => ({
    id: nextId(),
    channel_id: channelId,
    metric,
    scope: 'window',
    value,
    result: { series: [], times: [] },
    window_start: 0,
    window_end: 42,
  })

  // 8 features de fenêtre × 2 canaux EMG. Le canal 1 est calibré : le moteur a
  // normalisé ses amplitudes EN PLACE en % MVC (valeurs plus petites que le canal 2).
  const channelFeatures: Array<[number, Record<string, number>]> = [
    [
      1,
      {
        rms: 34.5,
        mav: 28.1,
        iemg: 61.4,
        peak: 96,
        mean_freq: 102.3,
        median_freq: 95.7,
        zero_crossing_rate: 412,
        waveform_length: 1834,
      },
    ],
    [
      2,
      {
        rms: 412.8,
        mav: 335.2,
        iemg: 702.9,
        peak: 1240,
        mean_freq: 98.6,
        median_freq: 91.2,
        zero_crossing_rate: 388,
        waveform_length: 2105,
      },
    ],
  ]
  const results: AnalyticsResult[] = []
  for (const [channelId, features] of channelFeatures) {
    for (const [metric, value] of Object.entries(features)) {
      results.push(windowFeature(channelId, metric, value))
    }
  }

  // Activation par canal EMG (`value=null`, structure dans `result`).
  results.push({
    id: nextId(),
    channel_id: 1,
    metric: 'activation',
    scope: 'session',
    value: null,
    result: {
      threshold: 48,
      phases: [
        [2.5, 6.75],
        [10.2, 14.9],
      ],
      activation_ratio: 0.13,
      n_phases: 2,
    },
  })
  results.push({
    id: nextId(),
    channel_id: 2,
    metric: 'activation',
    scope: 'session',
    value: null,
    result: { threshold: 52, phases: [[1.8, 5.4]], activation_ratio: 0.09, n_phases: 1 },
  })

  // Nombre de répétitions (IMU, `channel_id=null`).
  results.push({
    id: nextId(),
    channel_id: null,
    metric: 'repetition_count',
    scope: 'session',
    value: 12,
    result: { source: 'manual_annotations' },
  })

  // Rapports de qualité : un par canal EMG + un global IMU.
  results.push(
    qualityResult(nextId(), 1, 'emg_raw', 86, [
      {
        code: 'missing_values',
        message: '3 lacunes > 20 ms dans le signal',
        severity: 'warning',
        channel: 1,
        start_idx: 4500,
        end_idx: 4720,
        value: null,
      },
    ]),
  )
  results.push(
    qualityResult(nextId(), 2, 'emg_raw', 64, [
      {
        code: 'saturation',
        message: '1,8 % d’échantillons saturés',
        severity: 'warning',
        channel: 2,
        start_idx: 9000,
        end_idx: 10500,
        value: 0.018,
      },
    ]),
  )
  results.push(qualityResult(nextId(), null, 'imu_accel', 97, []))

  return {
    id: options.id ?? SUCCEEDED_RUN_ID,
    session_id: sessionId,
    status: 'succeeded',
    algorithm_version: ALGORITHM_VERSION,
    params: null,
    input_summary: {
      sample_rates: { emg_raw: 1000, imu_accel: 100 },
      device_models: ['Demo EMG (EMG-X)', 'Demo IMU (IMU-1)'],
      protocol_version: 1,
      // Clé = numéro de canal en string ; calibration applicable au canal 1 uniquement.
      calibration: { '1': { id: 'cal-1', mvc_rms: 520 } },
      manual_reps: 12,
      n_streams: 3,
      caveats: ['low_signal_quality'],
    },
    started_at: '2026-11-20T08:45:02Z',
    finished_at: '2026-11-20T08:45:39Z',
    triggered_by: 'auto',
    is_pinned: options.isPinned ?? true,
    created_at: CREATED_AT,
    results,
  }
}

/**
 * // MOCK(backend-09) — Réponse de `GET /analytics/` : run réussi + caveats à la
 * racine (`SessionAnalytics`, champ déclaré dans le schéma généré). Par défaut
 * `['low_signal_quality']`. Les runs de la liste/détail restent `AnalysisRun`
 * (sans caveats) — voir `baseSucceededRun`.
 */
export function succeededRunFixture(
  sessionId: string,
  options: { id?: string; isPinned?: boolean; caveats?: string[] } = {},
): SessionAnalytics {
  const { caveats, ...runOptions } = options
  return {
    ...baseSucceededRun(sessionId, runOptions),
    caveats: caveats ?? ['low_signal_quality'],
  }
}

/**
 * // MOCK(backend-09) — Enveloppe un run en réponse de `GET /analytics/`
 * (`SessionAnalytics` : le run + ses caveats à la racine, required dans le schéma).
 * Les autres endpoints (liste des runs, création) renvoient le run seul (`AnalysisRun`).
 */
export function currentRunResponse(run: AnalysisRun, caveats: string[] = []): SessionAnalytics {
  return { ...run, caveats }
}

/** // MOCK(backend-09) — Run en attente de traitement (aucun résultat). */
export function pendingRunFixture(
  sessionId: string,
  options: { id?: string; params?: Record<string, unknown> } = {},
): AnalysisRun {
  return {
    id: options.id ?? PENDING_RUN_ID,
    session_id: sessionId,
    status: 'pending',
    algorithm_version: ALGORITHM_VERSION,
    params: options.params ?? { calibration: { window_s: 0.5 } },
    started_at: null,
    finished_at: null,
    triggered_by: 'user',
    is_pinned: false,
    created_at: CREATED_AT,
    results: [],
  }
}

/** // MOCK(backend-09) — Run en cours de traitement (aucun résultat). */
export function runningRunFixture(sessionId: string, options: { id?: string } = {}): AnalysisRun {
  return {
    id: options.id ?? PENDING_RUN_ID,
    session_id: sessionId,
    status: 'running',
    algorithm_version: ALGORITHM_VERSION,
    params: null,
    started_at: '2026-11-20T08:45:05Z',
    finished_at: null,
    triggered_by: 'user',
    is_pinned: false,
    created_at: CREATED_AT,
    results: [],
  }
}

/** // MOCK(backend-09) — Run échoué (message d'erreur lisible, aucun résultat). */
export function failedRunFixture(sessionId: string, options: { id?: string } = {}): AnalysisRun {
  return {
    id: options.id ?? FAILED_RUN_ID,
    session_id: sessionId,
    status: 'failed',
    algorithm_version: ALGORITHM_VERSION,
    params: null,
    started_at: '2026-11-20T08:45:03Z',
    finished_at: '2026-11-20T08:45:04Z',
    error:
      'Échec du traitement : signal IMU tronqué (imu_accel, 4 200 échantillons sur 4 200 attendus).',
    triggered_by: 'auto',
    is_pinned: false,
    created_at: CREATED_AT,
    results: [],
  }
}

/**
 * // MOCK(backend-09) — Historique d'une séance : run épinglé réussi, un autre réussi,
 * un échec et un en attente (l'ordre affiché est celui du backend). Les entrées sont
 * des `AnalysisRun` purs : pas de caveats (champ propre à `SessionAnalytics`).
 */
export function runsListFixture(sessionId: string): AnalysisRun[] {
  return [
    baseSucceededRun(sessionId, { id: PINNED_RUN_ID, isPinned: true }),
    baseSucceededRun(sessionId, { id: SUCCEEDED_RUN_ID, isPinned: false }),
    failedRunFixture(sessionId),
    pendingRunFixture(sessionId),
  ]
}
