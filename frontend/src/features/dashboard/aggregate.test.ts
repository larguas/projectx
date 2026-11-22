import { describe, expect, it } from 'vitest'

import type { SessionAnalytics } from '@/features/analytics/types'
import type { SessionListRow } from '@/features/sessions/sessionApi'

import {
  attentionSessions,
  buildTrendSeries,
  computeDashboardStats,
  deriveOnboarding,
  isAttentionSession,
  meanWindowMetric,
  trendCaveatCodes,
} from './aggregate'

/** Référent sportif commun aux fixtures. */
const ATHLETE = { id: 'athlete-1', sport: 'weightlifting' }

function makeSession(overrides: Partial<SessionListRow> = {}): SessionListRow {
  return {
    id: 'session-1',
    athlete: { ...ATHLETE },
    session_type: 'training',
    setup: null,
    setup_declared: false,
    exercise: null,
    workout: null,
    status: 'completed',
    source: 'mobile',
    protocol_version: 1,
    started_at: null,
    ended_at: null,
    calibration_type: null,
    created_at: '2026-11-20T10:00:00Z',
    warnings: [],
    notes: '',
    ...overrides,
  }
}

function makeRun(overrides: Partial<SessionAnalytics> = {}): SessionAnalytics {
  return {
    id: 'run-1',
    session_id: 'session-1',
    algorithm_version: '1.0.0',
    created_at: '2026-11-20T10:05:00Z',
    results: [],
    caveats: [],
    ...overrides,
  }
}

/** Résultat de portée `window` (un par canal). */
function windowResult(id: string, metric: string, value: number | null, channelId: number) {
  return { id, channel_id: channelId, metric, scope: 'window' as const, value }
}

const NOW = new Date('2026-11-22T12:00:00Z')

describe('computeDashboardStats', () => {
  it('renvoie des valeurs vides pour une liste vide', () => {
    expect(computeDashboardStats([], NOW)).toEqual({
      weekCount: 0,
      monthCount: 0,
      totalDurationS: null,
      lastSession: null,
      attentionCount: 0,
    })
  })

  it('compte les séances sur les fenêtres de 7 et 30 jours (borne incluse)', () => {
    const sessions = [
      makeSession({ id: 'week-edge', created_at: '2026-11-15T12:00:00Z' }),
      makeSession({ id: 'week-outside', created_at: '2026-11-15T11:59:59.999Z' }),
      makeSession({ id: 'month-edge', created_at: '2026-10-23T12:00:00Z' }),
      makeSession({ id: 'old', created_at: '2026-10-01T08:00:00Z' }),
    ]
    const stats = computeDashboardStats(sessions, NOW)
    expect(stats.weekCount).toBe(1)
    expect(stats.monthCount).toBe(3)
  })

  it('somme les durées des séances avec début et fin valides', () => {
    const sessions = [
      makeSession({
        id: 'a',
        started_at: '2026-11-20T10:00:00Z',
        ended_at: '2026-11-20T10:30:00Z',
      }),
      makeSession({
        id: 'b',
        started_at: '2026-11-21T09:00:00Z',
        ended_at: '2026-11-21T11:05:00Z',
      }),
      makeSession({ id: 'c', started_at: '2026-11-21T09:00:00Z' }),
      makeSession({
        id: 'd',
        started_at: '2026-11-21T10:00:00Z',
        ended_at: '2026-11-21T09:00:00Z',
      }),
    ]
    expect(computeDashboardStats(sessions, NOW).totalDurationS).toBe(1800 + 7500)
  })

  it('identifie la séance la plus récente', () => {
    const older = makeSession({ id: 'older', created_at: '2026-11-01T10:00:00Z' })
    const newer = makeSession({ id: 'newer', created_at: '2026-11-21T10:00:00Z' })
    expect(computeDashboardStats([older, newer], NOW).lastSession?.id).toBe('newer')
  })

  it('compte les séances échouées ou avec avertissements (sans double comptage)', () => {
    const sessions = [
      makeSession({ id: 'ok' }),
      makeSession({ id: 'failed', status: 'failed' }),
      makeSession({ id: 'warned', warnings: ['setup_not_declared'] }),
      makeSession({ id: 'both', status: 'failed', warnings: ['setup_not_declared'] }),
    ]
    expect(computeDashboardStats(sessions, NOW).attentionCount).toBe(3)
  })
})

describe('meanWindowMetric', () => {
  it('moyenne les valeurs finies de la métrique demandée sur tous les canaux', () => {
    const run = makeRun({
      results: [
        windowResult('r1', 'rms', 100, 1),
        windowResult('r2', 'rms', 200, 2),
        windowResult('r3', 'mav', 50, 1),
        { id: 'r4', channel_id: null, metric: 'repetition_count', scope: 'session' as const },
      ],
    })
    expect(meanWindowMetric(run, 'rms')).toBe(150)
  })

  it('ignore les valeurs non finies et renvoie null sans valeur calculable', () => {
    const run = makeRun({
      results: [windowResult('r1', 'rms', Number.NaN, 1), windowResult('r2', 'rms', null, 2)],
    })
    expect(meanWindowMetric(run, 'rms')).toBeNull()
  })

  it('mappe les ids backend (mean_freq → mean_frequency)', () => {
    const run = makeRun({ results: [windowResult('r1', 'mean_freq', 12.5, 1)] })
    expect(meanWindowMetric(run, 'mean_frequency')).toBe(12.5)
    expect(meanWindowMetric(run, 'rms')).toBeNull()
  })
})

describe('buildTrendSeries', () => {
  it('ne contient que les séances terminées de la fenêtre, dans l’ordre chronologique', () => {
    const sessions = [
      makeSession({ id: 's3', created_at: '2026-11-21T10:00:00Z' }),
      makeSession({ id: 's1', created_at: '2026-11-16T10:00:00Z' }),
      makeSession({ id: 's2', status: 'failed', created_at: '2026-11-18T10:00:00Z' }),
      makeSession({ id: 's0', created_at: '2026-11-10T10:00:00Z' }),
    ]
    const runs = new Map([
      ['s3', makeRun({ session_id: 's3', results: [windowResult('a', 'rms', 30, 1)] })],
      ['s1', makeRun({ session_id: 's1', results: [windowResult('b', 'rms', 10, 1)] })],
    ])
    const series = buildTrendSeries(sessions, runs, 'rms', 'week', NOW)
    expect(series.map((point) => point.sessionId)).toEqual(['s1', 's3'])
    expect(series[0]?.value).toBe(10)
  })

  it('exclut les séances sans run ou sans valeur pour l’indicateur', () => {
    const sessions = [
      makeSession({ id: 'no-run', created_at: '2026-11-20T10:00:00Z' }),
      makeSession({ id: 'null-run', created_at: '2026-11-21T10:00:00Z' }),
      makeSession({ id: 'no-value', created_at: '2026-11-22T09:00:00Z' }),
      makeSession({ id: 'ok', created_at: '2026-11-22T10:00:00Z' }),
    ]
    const runs = new Map([
      ['null-run', null],
      ['no-value', makeRun({ session_id: 'no-value', results: [windowResult('a', 'mav', 5, 1)] })],
      [
        'ok',
        makeRun({
          session_id: 'ok',
          results: [windowResult('b', 'rms', 42, 1), windowResult('c', 'rms', 58, 2)],
        }),
      ],
    ])
    const series = buildTrendSeries(sessions, runs, 'rms', 'week', NOW)
    expect(series).toEqual([{ sessionId: 'ok', date: '2026-11-22T10:00:00Z', value: 50 }])
  })

  it('suit la période demandée (month = 30 jours, borne incluse)', () => {
    const inside = makeSession({ id: 'in', created_at: '2026-10-23T12:00:00Z' })
    const outside = makeSession({ id: 'out', created_at: '2026-10-23T11:59:59.999Z' })
    const runs = new Map([
      ['in', makeRun({ session_id: 'in', results: [windowResult('a', 'rms', 1, 1)] })],
      ['out', makeRun({ session_id: 'out', results: [windowResult('b', 'rms', 2, 1)] })],
    ])
    const series = buildTrendSeries([inside, outside], runs, 'rms', 'month', NOW)
    expect(series.map((point) => point.sessionId)).toEqual(['in'])
  })
})

describe('deriveOnboarding', () => {
  it('coche toutes les étapes quand l’état réel est complet', () => {
    const state = deriveOnboarding({
      hasOwnProfile: true,
      hasDevice: true,
      hasPcClient: true,
      hasFirstSession: true,
    })
    expect(state.allDone).toBe(true)
    expect(state.steps.map((step) => step.done)).toEqual([true, true, true, true])
  })

  it('reflète un état réel partiel et garde l’ordre du parcours', () => {
    const state = deriveOnboarding({
      hasOwnProfile: true,
      hasDevice: false,
      hasPcClient: true,
      hasFirstSession: false,
    })
    expect(state.allDone).toBe(false)
    expect(state.steps).toEqual([
      { id: 'profile', done: true },
      { id: 'device', done: false },
      { id: 'pcClient', done: true },
      { id: 'firstSession', done: false },
    ])
  })

  it('reste entièrement à faire pour un compte vierge', () => {
    const state = deriveOnboarding({
      hasOwnProfile: false,
      hasDevice: false,
      hasPcClient: false,
      hasFirstSession: false,
    })
    expect(state.allDone).toBe(false)
    expect(state.steps.every((step) => !step.done)).toBe(true)
  })
})

describe('attentionSessions', () => {
  it('ne retient que les séances échouées ou averties, plus récentes d’abord', () => {
    const sessions = [
      makeSession({ id: 'ok', created_at: '2026-11-21T10:00:00Z' }),
      makeSession({ id: 'failed-old', status: 'failed', created_at: '2026-11-01T10:00:00Z' }),
      makeSession({
        id: 'warned-recent',
        warnings: ['no_applicable_calibration'],
        created_at: '2026-11-20T10:00:00Z',
      }),
      makeSession({
        id: 'both',
        status: 'failed',
        warnings: ['setup_not_declared'],
        created_at: '2026-11-19T10:00:00Z',
      }),
    ]
    expect(attentionSessions(sessions).map((session) => session.id)).toEqual([
      'warned-recent',
      'both',
      'failed-old',
    ])
  })

  it('renvoie une liste vide quand rien n’est à examiner', () => {
    expect(attentionSessions([makeSession()])).toEqual([])
  })

  it('isAttentionSession : échec OU avertissement, jamais les deux comptés deux fois', () => {
    expect(isAttentionSession(makeSession({ status: 'failed' }))).toBe(true)
    expect(isAttentionSession(makeSession({ warnings: ['setup_not_declared'] }))).toBe(true)
    expect(isAttentionSession(makeSession())).toBe(false)
  })
})

describe('trendCaveatCodes', () => {
  it('réunit les codes de réserves des séances terminées de la fenêtre, sans doublons', () => {
    const sessions = [
      makeSession({ id: 'a', created_at: '2026-11-20T10:00:00Z' }),
      makeSession({ id: 'b', created_at: '2026-11-21T10:00:00Z' }),
      makeSession({ id: 'old', created_at: '2026-10-01T10:00:00Z' }),
      makeSession({ id: 'failed', status: 'failed', created_at: '2026-11-21T11:00:00Z' }),
    ]
    const runs = new Map([
      ['a', makeRun({ session_id: 'a', caveats: ['setup_not_declared'] })],
      [
        'b',
        makeRun({ session_id: 'b', caveats: ['setup_not_declared', 'no_applicable_calibration'] }),
      ],
      ['old', makeRun({ session_id: 'old', caveats: ['low_signal_quality'] })],
    ])
    expect(trendCaveatCodes(sessions, runs, 'week', NOW)).toEqual([
      'setup_not_declared',
      'no_applicable_calibration',
    ])
  })

  it('ignore les séances sans run réussi et renvoie vide sans réserve', () => {
    const sessions = [makeSession({ id: 'no-run' }), makeSession({ id: 'null-run' })]
    const runs = new Map<string, SessionAnalytics | null>([['null-run', null]])
    expect(trendCaveatCodes(sessions, runs, 'month', NOW)).toEqual([])
  })
})
