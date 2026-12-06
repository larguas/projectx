import { describe, expect, it, vi } from 'vitest'
import type { QueryClient } from '@tanstack/react-query'

import { queryKeys } from '@/api/queryKeys'
import { invalidateForEvent, sessionInvalidationKeys, userInvalidationKeys } from './events'

const SESSION_ID = '11111111-1111-4111-8111-111111111111'

describe('Mappage événement → invalidations (F18)', () => {
  it('session.status_changed invalide détail + liste + signaux de la séance', () => {
    const keys = sessionInvalidationKeys({
      type: 'session.status_changed',
      timestamp: 't',
      session_id: SESSION_ID,
      status: 'recording',
      previous_status: 'created',
    })
    expect(keys).toEqual([
      queryKeys.sessions.detail(SESSION_ID),
      queryKeys.sessions.all,
      // La fin d'enregistrement change la source des signaux (segments →
      // fichiers consolidés) : toutes les fenêtres de la séance sont invalidées.
      ['signals', SESSION_ID],
    ])
  })

  it('ingestion.progress invalide détail + stats d’ingestion + signaux', () => {
    const keys = sessionInvalidationKeys({
      type: 'ingestion.progress',
      timestamp: 't',
      session_id: SESSION_ID,
      blocks_received: 3,
      blocks_duplicates: 0,
      blocks_rejected: 0,
      missing_sequences: 0,
    })
    expect(keys).toEqual([
      queryKeys.sessions.detail(SESSION_ID),
      queryKeys.sessions.ingestion(SESSION_ID),
      // L'onglet Signaux suit l'ingestion en direct (aperçu = données décimées).
      ['signals', SESSION_ID],
    ])
  })

  it('analysis.succeeded invalide les analyses + détail + tableau de bord', () => {
    const keys = sessionInvalidationKeys({
      type: 'analysis.succeeded',
      timestamp: 't',
      session_id: SESSION_ID,
      run_id: '22222222-2222-4222-8222-222222222222',
    })
    expect(keys).toContainEqual(queryKeys.analytics.current(SESSION_ID))
    expect(keys).toContainEqual(queryKeys.analytics.runs(SESSION_ID))
    expect(keys).toContainEqual(queryKeys.sessions.detail(SESSION_ID))
    expect(keys).toContainEqual(queryKeys.dashboard.all)
  })

  it('session.acquisition_paused / resumed / stopped invalident détail + capteurs', () => {
    for (const type of [
      'session.acquisition_paused',
      'session.acquisition_resumed',
      'session.acquisition_stopped',
    ] as const) {
      const keys = sessionInvalidationKeys({
        type,
        timestamp: 't',
        session_id: SESSION_ID,
        state: 'paused',
      })
      expect(keys).toContainEqual(queryKeys.sessions.detail(SESSION_ID))
      expect(keys).toContainEqual(queryKeys.devices.all)
    }
  })

  it('device.connection_changed invalide la liste des capteurs', () => {
    const keys = userInvalidationKeys({
      type: 'device.connection_changed',
      timestamp: 't',
      device_id: 'dev-1',
      connected: false,
      battery_level: null,
      acquisition_state: null,
      session_id: null,
    })
    expect(keys).toEqual([queryKeys.devices.all])
  })

  it('notification.created invalide la file de notifications', () => {
    const keys = userInvalidationKeys({
      type: 'notification.created',
      timestamp: 't',
      notification: {
        id: '1',
        type: 'analysis',
        title: 't',
        message: 'm',
        object_type: 'session',
        object_id: SESSION_ID,
        read_at: null,
        created_at: 't',
      },
    })
    expect(keys).toEqual([queryKeys.notifications.all])
  })

  it('grant.requested invalide notifications + partages', () => {
    const keys = userInvalidationKeys({
      type: 'grant.requested',
      timestamp: 't',
      grant_id: '33333333-3333-4333-8333-333333333333',
      status: 'pending',
      athlete_id: '44444444-4444-4444-8444-444444444444',
      grantee_type: 'coach',
    })
    expect(keys).toEqual([queryKeys.notifications.all, queryKeys.grants.all])
  })

  it('invalidateForEvent appelle bien les invalidations (session vs utilisateur)', () => {
    const invalidate = vi.fn()
    const queryClient = { invalidateQueries: invalidate } as unknown as QueryClient

    invalidateForEvent(queryClient, {
      type: 'ingestion.progress',
      timestamp: 't',
      session_id: SESSION_ID,
      blocks_received: 1,
      blocks_duplicates: 0,
      blocks_rejected: 0,
      missing_sequences: 0,
    })
    expect(invalidate).toHaveBeenCalledTimes(3)

    invalidate.mockClear()
    invalidateForEvent(queryClient, {
      type: 'notification.created',
      timestamp: 't',
      notification: {
        id: '1',
        type: 'analysis',
        title: 't',
        message: 'm',
        object_type: 'session',
        object_id: SESSION_ID,
        read_at: null,
        created_at: 't',
      },
    })
    expect(invalidate).toHaveBeenCalledTimes(1)
  })
})
