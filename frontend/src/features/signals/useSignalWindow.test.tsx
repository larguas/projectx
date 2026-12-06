import { act, renderHook, waitFor } from '@testing-library/react'
import type { UseQueryResult } from '@tanstack/react-query'
import { http, HttpResponse } from 'msw'
import { useState } from 'react'
import { describe, expect, it, vi } from 'vitest'

import { TEST_API_ORIGIN } from '@/test/api-origin'
import { renderWithProviders } from '@/test/render'
import { server } from '@/test/server'

vi.stubEnv('VITE_API_BASE_URL', TEST_API_ORIGIN)

// Imports dynamiques APRÈS le stub : le client d’API résout l’origine au chargement
// du module (un import statique de `@/api/client` — ou de `@/api/queryClient`, qui
// l’importe pour la politique de retry — créerait le client avant le stub).
const { createQueryClient } = await import('@/api/queryClient')
const { roundWindow, useDebouncedValue, useSignalWindow } = await import('./useSignalWindow')
const {
  makeRawWindowResponse,
  makeSessionSignals,
  makeSignalChannel,
  rawBackendResponse,
  SESSION_ID,
} = await import('./fixtures')

import type { SessionSignals, SignalWindow } from './types'

const O = TEST_API_ORIGIN
const SIGNALS_URL = `${O}/api/v1/sessions/${SESSION_ID}/signals/`
const MAX_POINTS = 240

/** Réponse dont la valeur encode la borne basse de la fenêtre (payloads distinguables). */
function windowPayload(startS: number): SessionSignals {
  return makeSessionSignals({
    emgChannels: [
      makeSignalChannel({
        channel: 1,
        label: 'ch_01',
        startS,
        endS: startS + 10,
        times: [startS],
        min: [startS * 100],
        max: [startS * 100 + 1],
      }),
    ],
  })
}

const delay = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms))

/** État du probe, lu par les tests entre les rendus. */
let windowSetter: ((window: SignalWindow | null) => void) | undefined
let latest: UseQueryResult<SessionSignals> | undefined

/** Sonde : fenêtre pilotée par le test via `windowSetter`, résultat capturé dans `latest`. */
function Probe({
  debounceMs = 0,
  sessionId = SESSION_ID,
}: {
  debounceMs?: number
  sessionId?: string
}) {
  const [window, setWindow] = useState<SignalWindow | null>(null)
  windowSetter = setWindow
  latest = useSignalWindow(sessionId, window, MAX_POINTS, { debounceMs })
  return null
}

function renderProbe(debounceMs = 0, sessionId: string = SESSION_ID) {
  windowSetter = undefined
  latest = undefined
  return renderWithProviders(
    [{ path: '/', element: <Probe debounceMs={debounceMs} sessionId={sessionId} /> }],
    { queryClient: createQueryClient() },
  )
}

describe('useSignalWindow (F12)', () => {
  it('une requête par fenêtre : changer de fenêtre → nouvelle requête avec les bonnes bornes', async () => {
    const requests: Array<{ start: string | null; end: string | null }> = []
    server.use(
      http.get(SIGNALS_URL, ({ request }) => {
        const url = new URL(request.url)
        requests.push({ start: url.searchParams.get('start'), end: url.searchParams.get('end') })
        return HttpResponse.json(rawBackendResponse)
      }),
    )

    renderProbe(0)

    await act(async () => {
      windowSetter?.({ startS: 0, endS: 10 })
      await delay(20)
    })
    await waitFor(() => expect(latest?.data).toBeDefined())
    expect(requests).toEqual([{ start: '0', end: '10' }])

    await act(async () => {
      windowSetter?.({ startS: 20, endS: 30 })
      await delay(20)
    })
    await waitFor(() => expect(requests.length).toBe(2))
    expect(requests[1]).toEqual({ start: '20', end: '30' })

    // Laisse le temps à d’éventuelles requêtes parasites de partir : il n’y en a pas.
    await act(async () => {
      await delay(50)
    })
    expect(requests.length).toBe(2)
  })

  it('anti-rebond : 3 changements rapides (< debounce) → seule la dernière fenêtre produit une requête', async () => {
    const requests: Array<{ start: string | null; end: string | null }> = []
    server.use(
      http.get(SIGNALS_URL, ({ request }) => {
        const url = new URL(request.url)
        requests.push({ start: url.searchParams.get('start'), end: url.searchParams.get('end') })
        return HttpResponse.json(rawBackendResponse)
      }),
    )

    // Debounce long : les trois changements espacés de 30 ms tombent dedans.
    renderProbe(400)

    await act(async () => {
      windowSetter?.({ startS: 0, endS: 10 })
      await delay(30)
    })
    await act(async () => {
      windowSetter?.({ startS: 5, endS: 15 })
      await delay(30)
    })
    await act(async () => {
      windowSetter?.({ startS: 20, endS: 30 })
    })

    // Le debounce n’a pas encore expiré : aucune requête.
    expect(requests.length).toBe(0)

    await waitFor(() => expect(requests.length).toBe(1))
    expect(requests[0]).toEqual({ start: '20', end: '30' })
    await waitFor(() => expect(latest?.data).toBeDefined())
  })

  it('annulation : un second zoom avant la réponse aborte le premier queryFn', async () => {
    const seenSignals: AbortSignal[] = []
    server.use(
      http.get(SIGNALS_URL, async ({ request }) => {
        seenSignals.push(request.signal)
        await delay(400) // Délai contrôlé : la première requête reste en vol.
        const start = Number(new URL(request.url).searchParams.get('start') ?? 0)
        return HttpResponse.json(makeRawWindowResponse(start))
      }),
    )

    renderProbe(0)

    await act(async () => {
      windowSetter?.({ startS: 0, endS: 10 })
      await delay(20)
    })
    // La première requête est en vol.
    await waitFor(() => expect(seenSignals.length).toBe(1))

    // Second zoom avant la réponse de la première requête.
    await act(async () => {
      windowSetter?.({ startS: 20, endS: 30 })
      await delay(20)
    })
    // Les données finales correspondent au dernier zoom.
    await waitFor(() => expect(latest?.data?.streams[0].channels[0].min[0]).toBe(2000))

    // Le signal du premier queryFn a bien été aborté.
    expect(seenSignals.length).toBe(2)
    expect(seenSignals[0].aborted).toBe(true)
    expect(latest?.data).toEqual(windowPayload(20))
  })

  it('cache : deux montages successifs même fenêtre/résolution → une seule requête', async () => {
    let requests = 0
    server.use(
      http.get(SIGNALS_URL, () => {
        requests += 1
        return HttpResponse.json(rawBackendResponse)
      }),
    )

    const queryClient = createQueryClient()
    const window: SignalWindow = { startS: 0, endS: 10 }

    function MountProbe() {
      latest = useSignalWindow(SESSION_ID, window, MAX_POINTS, { debounceMs: 0 })
      return null
    }

    const first = renderWithProviders([{ path: '/', element: <MountProbe /> }], { queryClient })
    await waitFor(() => expect(latest?.data).toBeDefined())
    expect(requests).toBe(1)
    first.unmount()

    // Deuxième montage, même fenêtre et même résolution : le cache suffit
    // (staleTime 30 s de `createQueryClient`).
    renderWithProviders([{ path: '/', element: <MountProbe /> }], { queryClient })
    await waitFor(() => expect(latest?.data).toBeDefined())
    expect(requests).toBe(1)
  })

  it('requête désactivée : fenêtre nulle (onglet non prêt) ou identifiant de séance absent', async () => {
    let requests = 0
    server.use(
      http.get(SIGNALS_URL, () => {
        requests += 1
        return HttpResponse.json(rawBackendResponse)
      }),
    )

    // Fenêtre nulle : aucune requête.
    const first = renderProbe(0)
    await act(async () => {
      await delay(50)
    })
    expect(requests).toBe(0)
    expect(latest?.status).toBe('pending')
    expect(latest?.fetchStatus).toBe('idle')
    first.unmount()

    // Identifiant de séance absent : aucune requête même avec une fenêtre.
    const second = renderProbe(0, '')
    await act(async () => {
      windowSetter?.({ startS: 0, endS: 10 })
      await delay(50)
    })
    expect(requests).toBe(0)
    expect(latest?.fetchStatus).toBe('idle')
    second.unmount()
  })

  it('refetchInterval : revalidation périodique (repli WebSocket indisponible)', async () => {
    let requests = 0
    server.use(
      http.get(SIGNALS_URL, () => {
        requests += 1
        return HttpResponse.json(rawBackendResponse)
      }),
    )

    const window: SignalWindow = { startS: 0, endS: 10 }

    function MountProbe() {
      latest = useSignalWindow(SESSION_ID, window, MAX_POINTS, {
        debounceMs: 0,
        refetchInterval: 50,
      })
      return null
    }

    const view = renderWithProviders([{ path: '/', element: <MountProbe /> }])
    await waitFor(() => expect(latest?.data).toBeDefined())
    const initial = requests
    // ~3 intervalles sans changement de fenêtre : la requête se revalide
    // périodiquement (staleTime 30 s outrepassé par `refetchInterval`).
    await act(async () => {
      await delay(180)
    })
    expect(requests).toBeGreaterThanOrEqual(initial + 2)
    view.unmount()
  })
})

describe('roundWindow (F12)', () => {
  it('arrondit les bornes à la milliseconde (clé de cache stable)', () => {
    expect(roundWindow({ startS: 0.123456, endS: 1.9999 })).toEqual({ startS: 0.123, endS: 2 })
    expect(roundWindow({ startS: 0, endS: 120 })).toEqual({ startS: 0, endS: 120 })
  })
})

describe('useDebouncedValue (F12)', () => {
  it('valeur initiale immédiate, puis valeur stabilisée après le délai', async () => {
    const { result, rerender } = renderHook(({ value }) => useDebouncedValue(value, 50), {
      initialProps: { value: 'a' },
    })
    expect(result.current).toBe('a')

    rerender({ value: 'b' })
    // Pas encore stabilisé : la valeur précédente est conservée.
    expect(result.current).toBe('a')

    await act(async () => {
      await delay(80)
    })
    expect(result.current).toBe('b')
  })
})
