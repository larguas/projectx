import { http, HttpResponse } from 'msw'
import { describe, expect, it, vi } from 'vitest'

import { TEST_API_ORIGIN } from '@/test/api-origin'
import { server } from '@/test/server'

vi.stubEnv('VITE_API_BASE_URL', TEST_API_ORIGIN)

// Import dynamique APRÈS le stub : le client d’API résout l’origine au chargement du module.
const { invalidateCalibration, listCalibrations } = await import('./calibrationApi')

const O = TEST_API_ORIGIN
const ATHLETE_ID = 'aa7e4d13-e2e3-4120-b839-9f19863cb8d8'
const SETUP_ID = '85420d48-93b0-4d33-8d3a-9652ff9cdf15'
const CALIBRATION_ID = 'c1a11111-1111-4111-8111-111111111111'

/** Réponse réelle observée sur le backend (calibration MVC applicable). */
const CALIBRATION = {
  id: CALIBRATION_ID,
  athlete: { id: ATHLETE_ID, sport: 'Rugby' },
  setup: { id: SETUP_ID, name: 'Placement démo', version: 1 },
  setup_channel: {
    id: 'c0000001-0000-4000-8000-000000000001',
    channel_id: 1,
    side: 'left',
    muscle: {
      id: 'a8a62e85-efe4-4921-9949-9491fe0ce57a',
      code: 'biceps_brachii',
      name: 'Biceps brachial',
    },
  },
  type: 'mvc',
  values: { mvc_rms: 42.5, window_s: 3 },
  algorithm_version: '1.0.0',
  valid_from: '2026-11-10T10:00:00Z',
  valid_until: null,
  invalidated_at: null,
  invalidation_reason: '',
  applicable: true,
  created_at: '2026-11-10T10:00:00Z',
  updated_at: '2026-11-10T10:00:00Z',
}

function paginated(results: object[], next: string | null = null) {
  return { count: results.length, next, previous: null, results }
}

describe('calibrationApi (F09)', () => {
  it('listCalibrations : GET /athletes/{id}/calibrations/ avec page et filtres', async () => {
    // Valeurs scalaires capturées (comme dans setupApi.test.ts) : un `URL | null`
    // assigné dans le callback MSW reste rétréci à `null` par tsc.
    let seenPathname: string | null = null
    const seenParams: Record<string, string | null> = {}
    server.use(
      http.get(`${O}/api/v1/athletes/:athletePk/calibrations/`, ({ request }) => {
        const url = new URL(request.url)
        seenPathname = url.pathname
        for (const key of ['page', 'setup', 'type', 'applicable']) {
          seenParams[key] = url.searchParams.get(key)
        }
        return HttpResponse.json(paginated([CALIBRATION]))
      }),
    )

    const data = await listCalibrations(ATHLETE_ID, 2, {
      setup: SETUP_ID,
      type: 'mvc',
      applicable: true,
    })

    expect(seenPathname).toBe(`/api/v1/athletes/${ATHLETE_ID}/calibrations/`)
    expect(seenParams.page).toBe('2')
    expect(seenParams.setup).toBe(SETUP_ID)
    expect(seenParams.type).toBe('mvc')
    expect(seenParams.applicable).toBe('true')
    expect(data.results).toHaveLength(1)
  })

  it('listCalibrations sans filtres : aucun paramètre superflu', async () => {
    let seenPage: string | null = null
    const seenParams: Record<string, string | null> = {}
    server.use(
      http.get(`${O}/api/v1/athletes/:athletePk/calibrations/`, ({ request }) => {
        const url = new URL(request.url)
        seenPage = url.searchParams.get('page')
        for (const key of ['setup', 'type', 'applicable']) {
          seenParams[key] = url.searchParams.get(key)
        }
        return HttpResponse.json(paginated([]))
      }),
    )

    await listCalibrations(ATHLETE_ID, 1)

    expect(seenPage).toBe('1')
    expect(seenParams.setup).toBeNull()
    expect(seenParams.type).toBeNull()
    expect(seenParams.applicable).toBeNull()
  })

  it('invalidateCalibration : POST du motif vers /calibrations/{id}/invalidate/', async () => {
    let seenBody: unknown = null
    const invalidated = {
      ...CALIBRATION,
      applicable: false,
      invalidated_at: '2026-11-15T12:00:00Z',
      invalidation_reason: 'Électrodes déplacées',
    }
    server.use(
      http.post(`${O}/api/v1/calibrations/:id/invalidate/`, async ({ request }) => {
        seenBody = await request.json()
        return HttpResponse.json(invalidated)
      }),
    )

    const result = await invalidateCalibration(CALIBRATION_ID, 'Électrodes déplacées')

    expect(seenBody).toEqual({ reason: 'Électrodes déplacées' })
    expect(result.applicable).toBe(false)
    expect(result.invalidation_reason).toBe('Électrodes déplacées')
  })

  it('invalidation déjà faite : 409 avec le code stable already_invalidated', async () => {
    server.use(
      http.post(`${O}/api/v1/calibrations/:id/invalidate/`, () =>
        HttpResponse.json(
          { error: { code: 'already_invalidated', message: 'Calibration déjà invalidée.' } },
          { status: 409 },
        ),
      ),
    )

    await expect(invalidateCalibration(CALIBRATION_ID, 'Deuxième tentative')).rejects.toMatchObject(
      {
        code: 'already_invalidated',
        status: 409,
      },
    )
  })

  it('invalidation sans droits : 403 avec le code stable forbidden', async () => {
    server.use(
      http.post(`${O}/api/v1/calibrations/:id/invalidate/`, () =>
        HttpResponse.json(
          { error: { code: 'forbidden', message: 'Accès refusé.' } },
          { status: 403 },
        ),
      ),
    )

    await expect(invalidateCalibration(CALIBRATION_ID, 'Motif')).rejects.toMatchObject({
      code: 'forbidden',
      status: 403,
    })
  })
})
