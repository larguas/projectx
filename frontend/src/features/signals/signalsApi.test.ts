import { http, HttpResponse } from 'msw'
import { describe, expect, it, vi } from 'vitest'

import { TEST_API_ORIGIN } from '@/test/api-origin'
import { server } from '@/test/server'

vi.stubEnv('VITE_API_BASE_URL', TEST_API_ORIGIN)

// Imports dynamiques APRÈS le stub : le client d’API résout l’origine au chargement
// du module (un import statique de `@/api/client` créerait le client avant le stub).
const { ApiError } = await import('@/api/client')
const { getSessionSignals } = await import('./signalsApi')
const { DEVICE_ID, rawBackendResponse, SESSION_ID } = await import('./fixtures')

const O = TEST_API_ORIGIN
const SIGNALS_URL = `${O}/api/v1/sessions/${SESSION_ID}/signals/`

describe('getSessionSignals (F12)', () => {
  it('200 : modèle parsé + start/end/max_points dans l’URL', async () => {
    server.use(
      http.get(SIGNALS_URL, ({ request }) => {
        const url = new URL(request.url)
        expect(url.searchParams.get('start')).toBe('0')
        expect(url.searchParams.get('end')).toBe('1.5')
        expect(url.searchParams.get('max_points')).toBe('240')
        return HttpResponse.json(rawBackendResponse)
      }),
    )

    const signals = await getSessionSignals(SESSION_ID, { start: 0, end: 1.5, maxPoints: 240 })
    // Modèle mappé attendu (parsing défensif de la réponse brute snake_case).
    expect(signals).toEqual({
      sessionId: SESSION_ID,
      streams: [
        {
          deviceId: DEVICE_ID,
          dataType: 'emg_raw',
          sampleRate: 500,
          units: 'raw',
          channels: [
            {
              channel: 1,
              label: 'ch_01',
              startS: 0,
              endS: 1.5,
              nPoints: 4,
              times: [0, 0.5, 1, 1.5],
              min: [-10, -8, -6, -4],
              max: [10, 8, 6, 4],
            },
            {
              channel: 2,
              label: 'ch_02',
              startS: 0,
              endS: 1.5,
              nPoints: 4,
              times: [0, 0.5, 1, 1.5],
              min: [-6, -5, -3, -2],
              max: [6, 5, 3, 2],
            },
          ],
        },
        {
          deviceId: DEVICE_ID,
          dataType: 'imu',
          sampleRate: 100,
          units: 'g',
          channels: [
            {
              channel: null,
              label: 'imu',
              startS: 0,
              endS: 1.5,
              nPoints: 4,
              times: [0, 0.5, 1, 1.5],
              min: [-0.2, -0.15, -0.1, -0.05],
              max: [0.2, 0.15, 0.1, 0.05],
            },
          ],
        },
      ],
    })
  })

  it('params undefined : query vide (openapi-fetch ne sérialise pas les undefined)', async () => {
    server.use(
      http.get(SIGNALS_URL, ({ request }) => {
        const url = new URL(request.url)
        expect(url.searchParams.size).toBe(0)
        return HttpResponse.json(rawBackendResponse)
      }),
    )

    await getSessionSignals(SESSION_ID)
  })

  it('409 : ApiError code session_not_completed (séance non terminée)', async () => {
    server.use(
      http.get(SIGNALS_URL, () =>
        HttpResponse.json(
          { error: { code: 'session_not_completed', message: 'La séance doit être terminée.' } },
          { status: 409 },
        ),
      ),
    )

    const promise = getSessionSignals(SESSION_ID)
    await expect(promise).rejects.toBeInstanceOf(ApiError)
    await expect(promise).rejects.toMatchObject({ code: 'session_not_completed', status: 409 })
  })

  it('404 : ApiError 404', async () => {
    server.use(
      http.get(SIGNALS_URL, () =>
        HttpResponse.json(
          { error: { code: 'not_found', message: 'Séance introuvable.' } },
          { status: 404 },
        ),
      ),
    )

    const promise = getSessionSignals(SESSION_ID)
    await expect(promise).rejects.toBeInstanceOf(ApiError)
    await expect(promise).rejects.toMatchObject({ code: 'not_found', status: 404 })
  })

  it('signal déjà aborté : ApiError réseau, aucune donnée renvoyée', async () => {
    server.use(http.get(SIGNALS_URL, () => HttpResponse.json(rawBackendResponse)))

    const controller = new AbortController()
    controller.abort()

    await expect(getSessionSignals(SESSION_ID, {}, controller.signal)).rejects.toMatchObject({
      name: 'ApiError',
      code: 'network_error',
      status: 0,
    })
  })
})
