import { http, HttpResponse } from 'msw'
import { describe, expect, it } from 'vitest'
import { TEST_API_ORIGIN } from '@/test/api-origin'
import { server } from '@/test/server'
import { ApiError, createApiClient, toApiError, unwrap } from './client'
import type { components } from './schema'

type HealthResponse = components['schemas']['HealthResponse']
type ErrorResponse = components['schemas']['ErrorResponse']

// Base absolue : le fetch de Node (intercepté par MSW sous Vitest) n'accepte pas d'URL relatives.
const api = createApiClient(TEST_API_ORIGIN)

describe('client API', () => {
  it('effectue un appel typé à /api/v1/health/', async () => {
    server.use(
      http.get(`${TEST_API_ORIGIN}/api/v1/health/`, () =>
        HttpResponse.json({ status: 'ok', checks: { app: 'ok', database: 'ok', redis: 'ok' } }),
      ),
    )

    const result = await api.GET('/api/v1/health/')

    expect(result.response.status).toBe(200)
    expect(result.error).toBeUndefined()
    expect(unwrap(result)).toEqual<HealthResponse>({
      status: 'ok',
      checks: { app: 'ok', database: 'ok', redis: 'ok' },
    })
  })

  it('convertit le format d’erreur du backend en ApiError', async () => {
    const body: ErrorResponse = {
      error: { code: 'service_unavailable', message: 'Service indisponible.', details: null },
    }
    server.use(
      http.get(`${TEST_API_ORIGIN}/api/v1/health/`, () => HttpResponse.json(body, { status: 503 })),
    )

    const result = await api.GET('/api/v1/health/')
    expect(result.response.status).toBe(503)
    expect(result.data).toBeUndefined()
    expect(result.error).toEqual(body)

    const error = toApiError(result.response.status, result.error)
    expect(error).toBeInstanceOf(ApiError)
    expect(error.status).toBe(503)
    expect(error.code).toBe('service_unavailable')
    expect(error.message).toBe('Service indisponible.')
    expect(error.details).toBeNull()
  })

  it('lève une ApiError via unwrap sur une réponse d’erreur', async () => {
    const body: ErrorResponse = {
      error: { code: 'internal_error', message: 'Erreur interne.', details: null },
    }
    server.use(
      http.get(`${TEST_API_ORIGIN}/api/v1/health/`, () => HttpResponse.json(body, { status: 500 })),
    )

    const result = await api.GET('/api/v1/health/')
    expect(() => unwrap(result)).toThrowError(ApiError)
  })

  it('tolère une réponse d’erreur sans corps', async () => {
    server.use(
      http.get(`${TEST_API_ORIGIN}/api/v1/health/`, () => new HttpResponse(null, { status: 502 })),
    )

    const result = await api.GET('/api/v1/health/')
    const error = toApiError(result.response.status, result.error)
    expect(error).toBeInstanceOf(ApiError)
    expect(error.status).toBe(502)
    expect(error.code).toBe('unknown_error')
  })
})
