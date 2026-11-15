import { http, HttpResponse } from 'msw'
import type { components } from '@/api/schema'
import { TEST_API_ORIGIN } from './api-origin'

type HealthResponse = components['schemas']['HealthResponse']

// MOCK(backend-01) : fixture du endpoint de santé ; le serveur backend démarre en F02.
const healthOk: HealthResponse = {
  status: 'ok',
  checks: { app: 'ok', database: 'ok', redis: 'ok' },
}

export const handlers = [
  http.get(`${TEST_API_ORIGIN}/api/v1/health/`, () => HttpResponse.json(healthOk)),
]
