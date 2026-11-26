import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { useSessionStore } from '@/features/authentication/sessionStore'
import { RealtimeProvider, useRealtimeStatus } from './RealtimeProvider'
import { FakeWebSocket, installFakeWebSocket } from './fakeWebSocket'

// Un sonde simple épingle l'état remonté par le contexte.
function StatusProbe() {
  const { status } = useRealtimeStatus()
  return <span data-testid="realtime-status">{status}</span>
}

function renderProvider() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  render(
    <QueryClientProvider client={queryClient}>
      <RealtimeProvider>
        <StatusProbe />
      </RealtimeProvider>
    </QueryClientProvider>,
  )
  return queryClient
}

describe('RealtimeProvider (F18)', () => {
  beforeEach(() => {
    installFakeWebSocket()
    useSessionStore.setState({ accessToken: 'token-for-provider', user: null })
  })

  afterEach(() => {
    vi.unstubAllGlobals()
    FakeWebSocket.reset()
    useSessionStore.setState({ accessToken: null, user: null })
  })

  it('ouvre la connexion /ws/notifications/ et expose le statut', async () => {
    renderProvider()

    await waitFor(() => expect(FakeWebSocket.instances).toHaveLength(1))
    expect(FakeWebSocket.last().url).toContain('/ws/notifications/')
    expect(FakeWebSocket.last().url).toContain('token=token-for-provider')
    const status = await screen.findByTestId('realtime-status')
    expect(status).toHaveTextContent(/connecting|connected/)
  })

  it('invalide les requêtes notifications sur notification.created', async () => {
    const queryClient = renderProvider()
    const invalidateSpy = vi.spyOn(queryClient, 'invalidateQueries')

    await waitFor(() => expect(FakeWebSocket.instances).toHaveLength(1))
    const socket = FakeWebSocket.last()
    socket.simulateOpen()

    socket.simulateMessage({
      type: 'notification.created',
      timestamp: '2026-11-25T10:00:00Z',
      notification: {
        id: '1',
        type: 'grant',
        title: 'Invitation de partage',
        message: 'message',
        object_type: 'grant',
        object_id: 'grant-1',
        read_at: null,
        created_at: '2026-11-25T10:00:00Z',
      },
    })

    // La throttle (4/s) applique l'invalidation à la fin de la fenêtre (trailing).
    await waitFor(() => expect(invalidateSpy).toHaveBeenCalled(), { timeout: 3000 })
  })

  it('ne se connecte PAS sans jeton', async () => {
    useSessionStore.setState({ accessToken: null, user: null })
    renderProvider()

    await waitFor(() => expect(FakeWebSocket.instances).toHaveLength(0), { timeout: 1000 })
  })
})
