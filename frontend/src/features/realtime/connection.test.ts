import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { RealtimeConnection } from './connection'
import { FakeWebSocket, installFakeWebSocket } from './fakeWebSocket'

const TOKEN = 'access-token-for-test'

function makeConnection(
  overrides: Partial<ConstructorParameters<typeof RealtimeConnection>[0]> = {},
) {
  const onEvent = vi.fn()
  const onStatus = vi.fn()
  const onUnavailable = vi.fn()
  const conn = new RealtimeConnection({
    path: '/notifications/',
    getToken: () => TOKEN,
    onEvent,
    onStatus,
    onUnavailable,
    heartbeatMs: 0, // désactivé sauf test dédié
    maxAttempts: 2,
    baseDelayMs: 100,
    maxDelayMs: 200,
    ...overrides,
  })
  return { conn, onEvent, onStatus, onUnavailable }
}

describe('RealtimeConnection (F18)', () => {
  beforeEach(() => {
    installFakeWebSocket()
    vi.useFakeTimers()
  })

  afterEach(() => {
    vi.useRealTimers()
    vi.unstubAllGlobals()
    FakeWebSocket.reset()
  })

  it('connecte avec le jeton en paramètre d’URL et expose le statut', () => {
    const { conn, onStatus } = makeConnection()
    conn.connect()

    expect(FakeWebSocket.instances).toHaveLength(1)
    const socket = FakeWebSocket.last()
    expect(socket.url).toContain('/ws/notifications/')
    expect(socket.url).toContain(`token=${TOKEN}`)
    expect(onStatus).toHaveBeenCalledWith('connecting')

    socket.simulateOpen()
    expect(onStatus).toHaveBeenCalledWith('connected')
    conn.disconnect()
  })

  it('ignore les pongs et délègue les événements métier', () => {
    const { conn, onEvent } = makeConnection()
    conn.connect()
    const socket = FakeWebSocket.last()
    socket.simulateOpen()

    socket.simulateMessage({ type: 'pong', timestamp: '2026-11-25T00:00:00Z' })
    expect(onEvent).not.toHaveBeenCalled()

    socket.simulateMessage({
      type: 'notification.created',
      timestamp: 't',
      notification: { id: '1' },
    })
    expect(onEvent).toHaveBeenCalledTimes(1)
    expect(onEvent.mock.calls[0][0]).toMatchObject({ type: 'notification.created' })
    conn.disconnect()
  })

  it('reconnecte avec attente exponentielle + gigue puis se déclare indisponible après épuisement', () => {
    const { conn, onStatus, onUnavailable } = makeConnection()
    conn.connect()
    const socket = FakeWebSocket.last()

    // Une perte puis une autre : les tentatives se suivent avec backoff.
    socket.simulateClose()
    expect(FakeWebSocket.instances).toHaveLength(1)
    vi.advanceTimersByTime(60_000)
    expect(FakeWebSocket.instances.length).toBeGreaterThan(1)

    // Épuisement des tentatives → unavailable.
    for (let i = 0; i < 5; i += 1) {
      const s = FakeWebSocket.last()
      s.simulateClose()
      vi.advanceTimersByTime(60_000)
    }
    expect(onUnavailable).toHaveBeenCalled()
    expect(onStatus).toHaveBeenLastCalledWith('unavailable')
    conn.disconnect()
  })

  it('régénère la connexion avec le NOUVEAU jeton (refresh)', () => {
    const { conn } = makeConnection()
    conn.connect()
    const socket = FakeWebSocket.last()
    socket.simulateOpen()

    conn.reconnectWith('fresh-token')

    expect(FakeWebSocket.instances).toHaveLength(2)
    const fresh = FakeWebSocket.last()
    expect(fresh.url).toContain('token=fresh-token')
    conn.disconnect()
  })

  it('ne se reconnecte pas après un close volontaire (déconnexion)', () => {
    const { conn } = makeConnection()
    conn.connect()
    const socket = FakeWebSocket.last()
    socket.simulateOpen()

    conn.disconnect()
    vi.advanceTimersByTime(60_000)

    expect(FakeWebSocket.instances).toHaveLength(1)
  })

  it('envoie un ping heartbeat tous les heartbeatMs (quand activé)', () => {
    const { conn } = makeConnection({ heartbeatMs: 1000 })
    conn.connect()
    const socket = FakeWebSocket.last()
    socket.simulateOpen()

    vi.advanceTimersByTime(1_100)
    expect(socket.sent).toHaveLength(1)
    expect(JSON.parse(socket.sent[0])).toMatchObject({ type: 'ping' })
    conn.disconnect()
  })

  it('reste fermé quand le jeton est absent (aucune connexion)', () => {
    const onStatus = vi.fn()
    const conn = new RealtimeConnection({
      path: '/notifications/',
      getToken: () => null,
      onEvent: vi.fn(),
      onStatus,
      heartbeatMs: 0,
    })
    conn.connect()

    expect(FakeWebSocket.instances).toHaveLength(0)
    expect(onStatus).toHaveBeenCalledWith('closed')
    conn.disconnect()
  })
})
