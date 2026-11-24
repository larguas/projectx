import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, renderHook, waitFor } from '@testing-library/react'
import type { ReactNode } from 'react'
import { http, HttpResponse } from 'msw'
import { describe, expect, it, vi } from 'vitest'

import { TEST_API_ORIGIN } from '@/test/api-origin'
import { server } from '@/test/server'

vi.stubEnv('VITE_API_BASE_URL', TEST_API_ORIGIN)

// Import dynamique APRÈS le stub : le client d’API résout l’origine au chargement du module.
const { useImportJob } = await import('./useImportJob')

const O = TEST_API_ORIGIN
const JOB_ID = 'b0000000-aaaa-4bbb-8ccc-d00000000001'
const JOB_URL = `${O}/api/v1/imports/${JOB_ID}/`

/** Détail de job typé sur le schéma généré (formes `ImportJob`). */
function jobFixture(overrides: Record<string, unknown> = {}) {
  return {
    id: JOB_ID,
    status: 'pending',
    session_id: null,
    stats: {},
    error_report_url: null,
    message: '',
    created_at: '2026-11-24T10:00:00Z',
    started_at: null,
    finished_at: null,
    ...overrides,
  }
}

function makeQueryClient() {
  return new QueryClient({ defaultOptions: { queries: { retry: false } } })
}

function makeWrapper(queryClient: QueryClient) {
  return function Wrapper({ children }: { children: ReactNode }) {
    return <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
  }
}

describe('useImportJob (F17)', () => {
  it('interroge toutes les 3 s tant que pending/processing, puis s’arrête après completed', async () => {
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
        http.get(JOB_URL, () => {
          calls += 1
          const status = calls === 1 ? 'pending' : calls === 2 ? 'processing' : 'completed'
          return HttpResponse.json(jobFixture({ status }))
        }),
      )
      const queryClient = makeQueryClient()
      const { result } = renderHook(() => useImportJob(JOB_ID), {
        wrapper: makeWrapper(queryClient),
      })

      // Premier fetch (non piloté par les timers).
      await advance(0)
      expect(calls).toBe(1)
      expect(result.current.data?.status).toBe('pending')
      expect(result.current.isProcessing).toBe(true)

      await advance(3000)
      expect(calls).toBe(2)
      expect(result.current.data?.status).toBe('processing')
      expect(result.current.isProcessing).toBe(true)

      await advance(3000)
      expect(calls).toBe(3)
      expect(result.current.data?.status).toBe('completed')
      expect(result.current.isProcessing).toBe(false)

      // Polling arrêté : plus aucune requête.
      await advance(12_000)
      expect(calls).toBe(3)
    } finally {
      vi.useRealTimers()
    }
  })

  it('ne requiert rien sans identifiant de job', async () => {
    let calls = 0
    server.use(
      http.get(JOB_URL, () => {
        calls += 1
        return HttpResponse.json(jobFixture())
      }),
    )
    const queryClient = makeQueryClient()
    const { result } = renderHook(() => useImportJob(null), {
      wrapper: makeWrapper(queryClient),
    })

    await act(async () => {})
    // Requête désactivée : aucune donnée, aucune erreur, aucun appel.
    expect(result.current.data).toBeUndefined()
    expect(result.current.error).toBeNull()
    expect(calls).toBe(0)
  })

  it('remonte l’erreur du détail (404 not_found)', async () => {
    server.use(
      http.get(`${O}/api/v1/imports/${JOB_ID}/`, () =>
        HttpResponse.json(
          { error: { code: 'not_found', message: 'Job introuvable.' } },
          { status: 404 },
        ),
      ),
    )
    const queryClient = makeQueryClient()
    const { result } = renderHook(() => useImportJob(JOB_ID), {
      wrapper: makeWrapper(queryClient),
    })

    await waitFor(() => expect(result.current.error).not.toBeNull())
    expect(result.current.error).toMatchObject({ code: 'not_found', status: 404 })
  })
})
