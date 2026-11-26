import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { renderHook, waitFor } from '@testing-library/react'
import type { ReactNode } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { queryKeys } from '@/api/queryKeys'
import { postInvalidation, useCrossTabInvalidation } from './crossTab'

const NOTIFICATIONS_KEY = ['notifications'] as const

function makeQueryClient() {
  return new QueryClient({ defaultOptions: { queries: { retry: false } } })
}

function makeWrapper(queryClient: QueryClient) {
  return function Wrapper({ children }: { children: ReactNode }) {
    return <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
  }
}

/** Canal « expéditeur » indépendant : simule un autre onglet (pas le premier). */
function makeSenderChannel(): BroadcastChannel {
  return new BroadcastChannel('emg-invalidate')
}

describe('crossTab (F18)', () => {
  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('postInvalidation publie un message sérialisable via le canal', () => {
    const spy = vi
      .spyOn(BroadcastChannel.prototype, 'postMessage')
      .mockImplementation(() => undefined)

    postInvalidation([queryKeys.notifications.all])

    expect(spy).toHaveBeenCalledWith({
      type: 'invalidate',
      keys: [['notifications']],
    })
  })

  it('postInvalidation ne publie rien sans clés', () => {
    const spy = vi
      .spyOn(BroadcastChannel.prototype, 'postMessage')
      .mockImplementation(() => undefined)

    postInvalidation([])

    expect(spy).not.toHaveBeenCalled()
  })

  it('useCrossTabInvalidation invalide les clés reçues d’un autre onglet', async () => {
    const queryClient = makeQueryClient()
    const invalidateSpy = vi.spyOn(queryClient, 'invalidateQueries')
    const sender = makeSenderChannel()

    renderHook(() => useCrossTabInvalidation(), { wrapper: makeWrapper(queryClient) })

    sender.postMessage({ type: 'invalidate', keys: [NOTIFICATIONS_KEY] })

    await waitFor(() => expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: ['notifications'] }))

    sender.close()
  })

  it('ignore les messages mal formés', async () => {
    const queryClient = makeQueryClient()
    const invalidateSpy = vi.spyOn(queryClient, 'invalidateQueries')
    const sender = makeSenderChannel()

    renderHook(() => useCrossTabInvalidation(), { wrapper: makeWrapper(queryClient) })

    sender.postMessage({ type: 'not-an-invalidate', keys: [NOTIFICATIONS_KEY] })
    sender.postMessage({ type: 'invalidate', keys: 'nope' })
    sender.postMessage({ type: 'invalidate', keys: [42] })

    await new Promise((resolve) => setTimeout(resolve, 50))
    expect(invalidateSpy).not.toHaveBeenCalled()

    sender.close()
  })
})
