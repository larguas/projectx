import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, renderHook, waitFor } from '@testing-library/react'
import type { ReactNode } from 'react'
import { http, HttpResponse } from 'msw'
import { describe, expect, it, vi } from 'vitest'

import { TEST_API_ORIGIN } from '@/test/api-origin'
import { server } from '@/test/server'

vi.stubEnv('VITE_API_BASE_URL', TEST_API_ORIGIN)

// Imports dynamiques APRÈS le stub : le client d’API résout l’origine au chargement du module.
const { ApiError } = await import('@/api/client')
const { useCurrentRun, useReprocess, useRuns } = await import('./hooks')
const {
  PENDING_RUN_ID,
  PINNED_RUN_ID,
  SUCCEEDED_RUN_ID,
  currentRunResponse,
  pendingRunFixture,
  runsListFixture,
  succeededRunFixture,
} = await import('./fixtures')

const O = TEST_API_ORIGIN
const SESSION_ID = 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee'
const CURRENT_URL = `${O}/api/v1/sessions/${SESSION_ID}/analytics/`
const RUNS_URL = `${O}/api/v1/sessions/${SESSION_ID}/analytics/runs/`

function makeQueryClient() {
  return new QueryClient({ defaultOptions: { queries: { retry: false } } })
}

function makeWrapper(queryClient: QueryClient) {
  return function Wrapper({ children }: { children: ReactNode }) {
    return <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
  }
}

describe('useCurrentRun (F11)', () => {
  it('interroge toutes les 3 s tant que pending/running, puis s’arrête après succeeded', async () => {
    vi.useFakeTimers()
    try {
      // Le traitement de la réponse (MSW/undici) planifie de courts timers : un petit
      // « settle » suit chaque avance pour laisser l’état TanStack se mettre à jour.
      // < 3000 ms, donc jamais de tick d’intervalle supplémentaire par étape.
      const SETTLE_MS = 100
      async function advance(ms: number) {
        await act(async () => {
          await vi.advanceTimersByTimeAsync(ms)
          await vi.advanceTimersByTimeAsync(SETTLE_MS)
        })
      }

      let calls = 0
      server.use(
        http.get(CURRENT_URL, () => {
          calls += 1
          const status = calls === 1 ? 'pending' : calls === 2 ? 'running' : 'succeeded'
          return HttpResponse.json(currentRunResponse({ ...pendingRunFixture(SESSION_ID), status }))
        }),
      )
      const queryClient = makeQueryClient()
      const { result } = renderHook(() => useCurrentRun(SESSION_ID), {
        wrapper: makeWrapper(queryClient),
      })

      // Premier fetch (non piloté par les timers).
      await advance(0)
      expect(calls).toBe(1)
      expect(result.current.data?.status).toBe('pending')

      await advance(3000)
      expect(calls).toBe(2)
      expect(result.current.data?.status).toBe('running')

      await advance(3000)
      expect(calls).toBe(3)
      expect(result.current.data?.status).toBe('succeeded')

      // Polling arrêté : plus aucune requête.
      await advance(12_000)
      expect(calls).toBe(3)
    } finally {
      vi.useRealTimers()
    }
  })

  it('demande ?run=<id> quand un run précis est sélectionné', async () => {
    let seenRun: string | null = null
    server.use(
      http.get(CURRENT_URL, ({ request }) => {
        seenRun = new URL(request.url).searchParams.get('run')
        return HttpResponse.json(succeededRunFixture(SESSION_ID))
      }),
    )
    const queryClient = makeQueryClient()
    const { result } = renderHook(() => useCurrentRun(SESSION_ID, SUCCEEDED_RUN_ID), {
      wrapper: makeWrapper(queryClient),
    })

    await waitFor(() => expect(result.current.data?.id).toBe(SUCCEEDED_RUN_ID))
    expect(seenRun).toBe(SUCCEEDED_RUN_ID)
  })

  it('remonte le code d’erreur 404 no_run (bascule sur l’état vide)', async () => {
    server.use(
      http.get(CURRENT_URL, () =>
        HttpResponse.json(
          { error: { code: 'no_run', message: 'Aucune analyse disponible pour cette séance.' } },
          { status: 404 },
        ),
      ),
    )
    const queryClient = makeQueryClient()
    const { result } = renderHook(() => useCurrentRun(SESSION_ID), {
      wrapper: makeWrapper(queryClient),
    })

    await waitFor(() => expect(result.current.error).toBeInstanceOf(ApiError))
    expect(result.current.error).toMatchObject({ code: 'no_run', status: 404 })
  })

  it('ne requiert rien sans identifiant de séance', async () => {
    let calls = 0
    server.use(
      http.get(CURRENT_URL, () => {
        calls += 1
        return HttpResponse.json(currentRunResponse(pendingRunFixture(SESSION_ID)))
      }),
    )
    const queryClient = makeQueryClient()
    const { result } = renderHook(() => useCurrentRun(''), { wrapper: makeWrapper(queryClient) })

    await act(async () => {})
    // TanStack v5 : requête désactivée → status « pending » mais fetchStatus « idle ».
    expect(result.current.status).toBe('pending')
    expect(result.current.fetchStatus).toBe('idle')
    expect(result.current.data).toBeUndefined()
    expect(calls).toBe(0)
  })
})

describe('useRuns (F11)', () => {
  it('liste les runs de la séance (tableau plat, ordre backend)', async () => {
    server.use(http.get(RUNS_URL, () => HttpResponse.json(runsListFixture(SESSION_ID))))
    const queryClient = makeQueryClient()
    const { result } = renderHook(() => useRuns(SESSION_ID), { wrapper: makeWrapper(queryClient) })

    await waitFor(() =>
      expect(result.current.data?.map((run) => run.id)).toEqual([
        PINNED_RUN_ID,
        SUCCEEDED_RUN_ID,
        'f09a0003-3333-4333-8333-333333333303',
        PENDING_RUN_ID,
      ]),
    )
  })
})

describe('useReprocess (F11)', () => {
  it('lance un run avec la fenêtre en secondes et invalide les clés analytics de la séance', async () => {
    const onLaunched = vi.fn()
    let postBody: unknown = null
    let currentGets = 0
    let runsGets = 0
    server.use(
      http.get(CURRENT_URL, () => {
        currentGets += 1
        return HttpResponse.json(succeededRunFixture(SESSION_ID))
      }),
      http.get(RUNS_URL, () => {
        runsGets += 1
        return HttpResponse.json(runsListFixture(SESSION_ID))
      }),
      http.post(RUNS_URL, async ({ request }) => {
        postBody = await request.json()
        return HttpResponse.json(pendingRunFixture(SESSION_ID), { status: 201 })
      }),
    )
    const queryClient = makeQueryClient()

    function useAll() {
      return {
        current: useCurrentRun(SESSION_ID),
        runs: useRuns(SESSION_ID),
        reprocess: useReprocess(SESSION_ID, onLaunched),
      }
    }
    const { result } = renderHook(() => useAll(), { wrapper: makeWrapper(queryClient) })

    await waitFor(() => expect(result.current.current.data?.status).toBe('succeeded'))
    const currentGetsBefore = currentGets
    const runsGetsBefore = runsGets

    act(() => {
      result.current.reprocess.mutate({ mvcWindowMs: 500 })
    })

    await waitFor(() => expect(onLaunched).toHaveBeenCalledWith(PENDING_RUN_ID))
    // Conversion ms → s faite dans le hook : le payload est en secondes.
    expect(postBody).toEqual({ params: { calibration: { window_s: 0.5 } } })

    // Invalidation des clés current + runs de la séance → refetch.
    await waitFor(() => expect(currentGets).toBeGreaterThan(currentGetsBefore))
    await waitFor(() => expect(runsGets).toBeGreaterThan(runsGetsBefore))
  })
})
