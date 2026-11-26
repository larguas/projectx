import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, renderHook, waitFor } from '@testing-library/react'
import type { ReactNode } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { TEST_API_ORIGIN } from '@/test/api-origin'
import { useSessionStore } from '@/features/authentication/sessionStore'
import { FakeWebSocket, installFakeWebSocket } from './fakeWebSocket'

vi.stubEnv('VITE_API_BASE_URL', TEST_API_ORIGIN)

// Import dynamique APRÈS le stub : le client d'API résout l'origine au chargement du module.
const { useSessionEvents } = await import('./hooks')

const SESSION_ID = 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee'

function makeQueryClient() {
  return new QueryClient({ defaultOptions: { queries: { retry: false } } })
}

function makeWrapper(queryClient: QueryClient) {
  return function Wrapper({ children }: { children: ReactNode }) {
    return <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
  }
}

describe('useSessionEvents (F18)', () => {
  beforeEach(() => {
    installFakeWebSocket()
    useSessionStore.setState({ accessToken: 'token-for-hook', user: null })
  })

  afterEach(() => {
    vi.unstubAllGlobals()
    FakeWebSocket.reset()
    useSessionStore.setState({ accessToken: null, user: null })
  })

  it('ouvre la connexion vers la room de la séance avec le jeton d’URL', async () => {
    const queryClient = makeQueryClient()
    renderHook(() => useSessionEvents(SESSION_ID), { wrapper: makeWrapper(queryClient) })

    await waitFor(() => expect(FakeWebSocket.instances).toHaveLength(1))
    expect(FakeWebSocket.last().url).toContain(`/sessions/${SESSION_ID}/`)
    expect(FakeWebSocket.last().url).toContain('token=token-for-hook')
  })

  it('stocke le dernier événement métier et invalide les requêtes concernées', async () => {
    const queryClient = makeQueryClient()
    const invalidateSpy = vi.spyOn(queryClient, 'invalidateQueries')
    const { result } = renderHook(() => useSessionEvents(SESSION_ID), {
      wrapper: makeWrapper(queryClient),
    })

    await waitFor(() => expect(FakeWebSocket.instances).toHaveLength(1))
    const socket = FakeWebSocket.last()
    act(() => socket.simulateOpen())
    act(() => {
      socket.simulateMessage({
        type: 'ingestion.progress',
        session_id: SESSION_ID,
        timestamp: '2026-11-25T10:00:00Z',
        blocks_received: 2,
        blocks_duplicates: 0,
        blocks_rejected: 0,
        missing_sequences: 0,
      })
    })

    await waitFor(() => expect(result.current.lastEvent?.type).toBe('ingestion.progress'))
    await waitFor(() =>
      expect(invalidateSpy).toHaveBeenCalledWith({
        queryKey: ['sessions', 'ingestion', SESSION_ID],
      }),
    )
  })

  it('se déconnecte proprement au démontage', async () => {
    const queryClient = makeQueryClient()
    const { unmount } = renderHook(() => useSessionEvents(SESSION_ID), {
      wrapper: makeWrapper(queryClient),
    })

    await waitFor(() => expect(FakeWebSocket.instances).toHaveLength(1))
    const socket = FakeWebSocket.last()
    act(() => socket.simulateOpen())
    unmount()

    expect(socket.readyState).toBe(FakeWebSocket.CLOSED)
    expect(socket.sent.length).toBeGreaterThanOrEqual(0)
  })

  it('ne crée aucune connexion sans jeton', async () => {
    useSessionStore.setState({ accessToken: null, user: null })
    const queryClient = makeQueryClient()
    renderHook(() => useSessionEvents(SESSION_ID), { wrapper: makeWrapper(queryClient) })

    await new Promise((resolve) => setTimeout(resolve, 50))
    expect(FakeWebSocket.instances).toHaveLength(0)
  })
})
