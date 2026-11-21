import { describe, expect, it } from 'vitest'

import { succeededRunFixture } from './fixtures'
import { toAnalysisView } from './mapping'
import type { AnalysisLabels, AnalyticsResult, SessionAnalytics } from './types'

const SESSION_ID = 'session-0001'

const LABELS: AnalysisLabels = {
  channels: [
    { channelId: 1, label: 'Biceps gauche' },
    { channelId: 2, label: 'Biceps droit' },
  ],
  imuLabel: 'IMU',
  setupName: null,
}

/** Réponse `SessionAnalytics` minimale (caveats required dans le schéma). */
function makeRun(overrides: Partial<SessionAnalytics> = {}): SessionAnalytics {
  return {
    id: 'run-test',
    session_id: SESSION_ID,
    algorithm_version: '09.1.0',
    created_at: '2026-11-20T08:45:00Z',
    results: [],
    caveats: [],
    ...overrides,
  }
}

function windowResult(
  channelId: number | null,
  metric: string,
  value: number | null,
): AnalyticsResult {
  return {
    id: `res-${metric}-${channelId ?? 'imu'}`,
    channel_id: channelId,
    metric,
    scope: 'window',
    value,
  }
}

function metricsOf(view: ReturnType<typeof toAnalysisView>, channelId: number) {
  const channel = view.channels.find((entry) => entry.channelId === channelId)
  expect(channel).toBeDefined()
  return (channel as NonNullable<typeof channel>).metrics
}

describe('toAnalysisView — ids de métriques', () => {
  it('mappe les ids backend vers les ids d’affichage avec unités du catalogue', () => {
    const run = makeRun({
      results: [
        windowResult(1, 'rms', 412.8),
        windowResult(1, 'mav', 335.2),
        windowResult(1, 'iemg', 702.9),
        windowResult(1, 'peak', 1240),
        windowResult(1, 'mean_freq', 98.6),
        windowResult(1, 'median_freq', 91.2),
        windowResult(1, 'zero_crossing_rate', 388),
        windowResult(1, 'waveform_length', 2105),
      ],
    })

    const view = toAnalysisView(run, LABELS)
    const metrics = metricsOf(view, 1)

    expect(metrics.map((metric) => metric.id)).toEqual([
      'rms',
      'mav',
      'iemg',
      'peak',
      'mean_frequency',
      'median_frequency',
      'zero_crossing',
      'waveform_length',
    ])
    expect(metrics).toContainEqual({
      id: 'mean_frequency',
      value: 98.6,
      unit: 'Hz',
      precision: 1,
      normalized: false,
    })
    expect(metrics).toContainEqual({
      id: 'zero_crossing',
      value: 388,
      unit: '/s',
      precision: 0,
      normalized: false,
    })
    expect(metrics).toContainEqual({
      id: 'rms',
      value: 412.8,
      unit: 'µV',
      precision: 1,
      normalized: false,
    })
  })

  it('ignore silencieusement les ids inconnus (jamais de crash)', () => {
    const run = makeRun({
      results: [
        windowResult(1, 'rms', 412.8),
        windowResult(1, 'mystery_metric', 5),
        windowResult(1, 'envelope', 7),
      ],
    })

    const view = toAnalysisView(run, LABELS)
    expect(metricsOf(view, 1).map((metric) => metric.id)).toEqual(['rms'])
  })

  it('conserve la valeur null (non calculable) sans la réinventer', () => {
    const run = makeRun({ results: [windowResult(1, 'rms', null)] })

    const view = toAnalysisView(run, LABELS)
    expect(metricsOf(view, 1)).toContainEqual({
      id: 'rms',
      value: null,
      unit: 'µV',
      precision: 1,
      normalized: false,
    })
  })
})

describe('toAnalysisView — canaux', () => {
  it('suit l’ordre de labels.channels puis ajoute les canaux non déclarés à la fin', () => {
    const labels: AnalysisLabels = {
      channels: [{ channelId: 2, label: 'Droit' }],
      imuLabel: 'IMU',
      setupName: null,
    }
    const run = makeRun({ results: [windowResult(1, 'rms', 10), windowResult(9, 'rms', 20)] })

    const view = toAnalysisView(run, labels)
    expect(view.channels.map((channel) => [channel.channelId, channel.label])).toEqual([
      [2, 'Droit'],
      [1, '1'],
      [9, '9'],
    ])
  })

  it('ne crée pas de canal pour les résultats IMU (channel_id=null)', () => {
    const run = makeRun({
      results: [
        {
          id: 'res-rep',
          channel_id: null,
          metric: 'repetition_count',
          scope: 'session' as const,
          value: 12,
        },
        windowResult(1, 'rms', 10),
      ],
    })

    const view = toAnalysisView(run, LABELS)
    expect(view.channels.map((channel) => channel.channelId)).toEqual([1, 2])
    expect(view.sessionLevel).toHaveLength(1)
  })
})

describe('toAnalysisView — activation', () => {
  it('somme les phases pour active_duration et lit activation_ratio de result', () => {
    const run = makeRun({
      results: [
        {
          id: 'res-activation',
          channel_id: 1,
          metric: 'activation',
          scope: 'session' as const,
          value: null,
          result: {
            threshold: 48,
            phases: [
              [0, 2.5],
              [10, 13],
            ],
            activation_ratio: 0.31,
            n_phases: 2,
          },
        },
      ],
    })

    const view = toAnalysisView(run, LABELS)
    expect(metricsOf(view, 1)).toContainEqual({
      id: 'active_duration',
      value: 5.5,
      unit: '',
      precision: 0,
      normalized: false,
    })
    expect(metricsOf(view, 1)).toContainEqual({
      id: 'activation_ratio',
      value: 0.31,
      unit: '%',
      precision: 0,
      normalized: false,
    })
  })

  it('ignore les phases mal formées et omet activation_ratio absent', () => {
    const run = makeRun({
      results: [
        {
          id: 'res-activation',
          channel_id: 1,
          metric: 'activation',
          scope: 'session' as const,
          value: null,
          result: { phases: [[1], [null, null], [5, 2]] },
        },
      ],
    })

    const view = toAnalysisView(run, LABELS)
    expect(metricsOf(view, 1)).toEqual([
      { id: 'active_duration', value: 0, unit: '', precision: 0, normalized: false },
    ])
  })
})

describe('toAnalysisView — normalisation % MVC', () => {
  it('normalise rms/mav/iemg/peak uniquement si la calibration s’applique au canal (fixture)', () => {
    const view = toAnalysisView(succeededRunFixture(SESSION_ID), LABELS)

    // Canal 1 : calibration applicable → amplitudes en % MVC.
    const channel1 = metricsOf(view, 1)
    for (const id of ['rms', 'mav', 'iemg', 'peak'] as const) {
      const metric = channel1.find((entry) => entry.id === id)
      expect(metric?.normalized).toBe(true)
      expect(metric?.unit).toBe('%')
    }
    expect(channel1.find((metric) => metric.id === 'mean_frequency')?.normalized).toBe(false)

    // Canal 2 : pas de calibration → unités brutes du catalogue.
    const channel2 = metricsOf(view, 2)
    expect(channel2.every((metric) => metric.normalized)).toBe(false)
    expect(channel2.find((metric) => metric.id === 'rms')?.unit).toBe('µV')
  })

  it('ne normalise pas un canal dont la clé de calibration n’est pas numérique', () => {
    const run = makeRun({
      input_summary: { calibration: { abc: { id: 'cal-1', mvc_rms: 520 } } },
      results: [windowResult(1, 'rms', 412.8)],
    })

    const view = toAnalysisView(run, LABELS)
    expect(metricsOf(view, 1).find((metric) => metric.id === 'rms')).toMatchObject({
      normalized: false,
      unit: 'µV',
    })
    expect(view.provenance.calibratedChannels).toEqual([])
  })
})

describe('toAnalysisView — niveau séance', () => {
  it('expose uniquement repetition_count (valeur ou null)', () => {
    const view = toAnalysisView(succeededRunFixture(SESSION_ID), LABELS)
    expect(view.sessionLevel).toEqual([
      { id: 'repetition_count', value: 12, unit: '', precision: 0, normalized: false },
    ])

    const nullView = toAnalysisView(
      makeRun({
        results: [
          {
            id: 'res-rep-null',
            channel_id: null,
            metric: 'repetition_count',
            scope: 'session' as const,
            value: null,
          },
        ],
      }),
      LABELS,
    )
    expect(nullView.sessionLevel).toEqual([
      { id: 'repetition_count', value: null, unit: '', precision: 0, normalized: false },
    ])
  })
})

describe('toAnalysisView — qualité', () => {
  it('produit un flux emg:<id> par canal + imu, avec plages converties en secondes (fixture)', () => {
    const view = toAnalysisView(succeededRunFixture(SESSION_ID), LABELS)

    expect(view.quality.map((stream) => stream.key)).toEqual(['emg:1', 'emg:2', 'imu'])
    expect(view.quality[0]).toMatchObject({
      label: 'Biceps gauche',
      score: 86,
      ok: true,
      durationS: 42,
    })
    // 4500/1000 → 4.5 s ; 4720/1000 → 4.72 s (fin exclusive).
    expect(view.quality[0].alerts[0].startS).toBeCloseTo(4.5)
    expect(view.quality[0].alerts[0].endS).toBeCloseTo(4.72)
    expect(view.quality[1].alerts[0]).toMatchObject({ code: 'saturation', severity: 'warning' })
    expect(view.quality[1].alerts[0].startS).toBeCloseTo(9)
    expect(view.quality[1].alerts[0].endS).toBeCloseTo(10.5)
    expect(view.quality[2]).toMatchObject({ key: 'imu', label: 'IMU', score: 97, alerts: [] })
  })

  it('met les plages à null quand la fréquence d’échantillonnage est inconnue', () => {
    const run = makeRun({
      input_summary: { sample_rates: {} },
      results: [
        {
          id: 'res-quality-imu',
          channel_id: null,
          metric: 'quality_score',
          scope: 'session' as const,
          value: 50,
          result: {
            score: 50,
            ok: false,
            data_type: 'imu_accel',
            duration_s: 10,
            alerts: [
              {
                code: 'timestamp_gap',
                message: 'Gap de 2 s',
                severity: 'error',
                channel: null,
                start_idx: 100,
                end_idx: 300,
                value: null,
              },
            ],
          },
        },
      ],
    })

    const view = toAnalysisView(run, LABELS)
    expect(view.quality).toHaveLength(1)
    expect(view.quality[0].alerts[0]).toMatchObject({ startS: null, endS: null, severity: 'error' })
  })

  it('n’affiche que les sévérités warning|error', () => {
    const run = makeRun({
      results: [
        {
          id: 'res-quality-emg',
          channel_id: 1,
          metric: 'quality_score',
          scope: 'session' as const,
          value: 90,
          result: {
            score: 90,
            ok: true,
            data_type: 'emg_raw',
            alerts: [
              {
                code: 'ok_signal',
                message: 'RAS',
                severity: 'info',
                channel: 1,
                start_idx: null,
                end_idx: null,
                value: null,
              },
              {
                code: 'saturation',
                message: 'Saturé',
                severity: 'warning',
                channel: 1,
                start_idx: 0,
                end_idx: 10,
                value: null,
              },
            ],
          },
        },
      ],
    })

    const view = toAnalysisView(run, LABELS)
    expect(view.quality[0].alerts.map((alert) => alert.code)).toEqual(['saturation'])
  })
})

describe('toAnalysisView — caveats racine', () => {
  it('lit les caveats de la réponse SessionAnalytics (fixture : low_signal_quality)', () => {
    const view = toAnalysisView(succeededRunFixture(SESSION_ID), LABELS)
    expect(view.caveats).toEqual(['low_signal_quality'])
  })

  it('transmet les codes tels quels, y compris inconnus ou vides (pas de recalcul)', () => {
    const withCaveats = makeRun({ caveats: ['setup_not_declared', 'mystery_code'] })
    expect(toAnalysisView(withCaveats, LABELS).caveats).toEqual([
      'setup_not_declared',
      'mystery_code',
    ])
    expect(toAnalysisView(makeRun(), LABELS).caveats).toEqual([])
  })
})

describe('toAnalysisView — provenance et champs optionnels', () => {
  it('gère l’absence de tous les champs optionnels (défensifs)', () => {
    const view = toAnalysisView(makeRun(), LABELS)

    expect(view.runId).toBe('run-test')
    expect(view.status).toBe('succeeded')
    expect(view.error).toBeNull()
    expect(view.provenance).toEqual({
      algorithmVersion: '09.1.0',
      processedAt: null,
      triggeredBy: null,
      isPinned: false,
      sampleRates: [],
      deviceModels: [],
      protocolVersion: null,
      calibratedChannels: [],
      manualReps: null,
      params: null,
      setupName: null,
    })
  })

  it('processedAt = finished_at sinon started_at ; traçabilité complète (fixture)', () => {
    const view = toAnalysisView(succeededRunFixture(SESSION_ID), LABELS)
    expect(view.provenance.processedAt).toBe('2026-11-20T08:45:39Z')
    expect(view.provenance.triggeredBy).toBe('auto')
    expect(view.provenance.isPinned).toBe(true)
    expect(view.provenance.sampleRates).toEqual([
      { dataType: 'emg_raw', rate: 1000 },
      { dataType: 'imu_accel', rate: 100 },
    ])
    expect(view.provenance.deviceModels).toEqual(['Demo EMG (EMG-X)', 'Demo IMU (IMU-1)'])
    expect(view.provenance.protocolVersion).toBe(1)
    expect(view.provenance.calibratedChannels).toEqual([1])
    expect(view.provenance.manualReps).toBe(12)

    const startedOnly = makeRun({ started_at: '2026-11-20T08:45:02Z' })
    expect(toAnalysisView(startedOnly, LABELS).provenance.processedAt).toBe('2026-11-20T08:45:02Z')
  })

  it('expose params tel quel si c’est un objet, sinon null', () => {
    const withParams = makeRun({ params: { calibration: { window_s: 0.5 } } })
    expect(toAnalysisView(withParams, LABELS).provenance.params).toEqual({
      calibration: { window_s: 0.5 },
    })
    const notARecord = makeRun({ params: 'inattendu' })
    expect(toAnalysisView(notARecord, LABELS).provenance.params).toBeNull()
  })
})
