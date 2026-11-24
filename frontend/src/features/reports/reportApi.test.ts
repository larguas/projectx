import { http, HttpResponse } from 'msw'
import { describe, expect, it, vi } from 'vitest'

import { TEST_API_ORIGIN } from '@/test/api-origin'
import { server } from '@/test/server'

vi.stubEnv('VITE_API_BASE_URL', TEST_API_ORIGIN)

// Import dynamique APRÈS le stub : le client d’API résout l’origine au chargement du module.
const { createSessionReport, getReport, listReports } = await import('./reportApi')

const O = TEST_API_ORIGIN
const ATHLETE_ID = 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee'
const SESSION_ID = 'c0000000-cccc-4ddd-8eee-ffffffffffff'
const REPORT_ID = 'd0000000-dddd-4eee-8fff-000000000001'

/** Détail de rapport typé sur le schéma généré (formes `SessionReport`). */
function reportFixture(overrides: Record<string, unknown> = {}) {
  return {
    id: REPORT_ID,
    session_id: SESSION_ID,
    format: 'json',
    status: 'completed',
    download_url: null,
    error: null,
    created_at: '2026-11-24T12:00:00Z',
    started_at: '2026-11-24T12:00:01Z',
    finished_at: '2026-11-24T12:00:05Z',
    ...overrides,
  }
}

describe('reportApi (F17)', () => {
  it('createSessionReport : 201 → accusé {id, status}', async () => {
    server.use(
      http.post(`${O}/api/v1/sessions/${SESSION_ID}/reports/`, async ({ request }) => {
        const body = (await request.json()) as { format: string }
        expect(body.format).toBe('json')
        return HttpResponse.json({ id: REPORT_ID, status: 'pending' }, { status: 201 })
      }),
    )

    const accepted = await createSessionReport(SESSION_ID, 'json')

    expect(accepted).toEqual({ id: REPORT_ID, status: 'pending' })
  })

  it('createSessionReport : 400 no_analysis (séance sans run abouti)', async () => {
    server.use(
      http.post(`${O}/api/v1/sessions/${SESSION_ID}/reports/`, () =>
        HttpResponse.json(
          { error: { code: 'no_analysis', message: 'Aucun run d’analyse abouti.' } },
          { status: 400 },
        ),
      ),
    )

    await expect(createSessionReport(SESSION_ID, 'pdf')).rejects.toMatchObject({
      status: 400,
      code: 'no_analysis',
    })
  })

  it('createSessionReport : 404 indistinct (séance inconnue ou invisible)', async () => {
    server.use(
      http.post(`${O}/api/v1/sessions/${SESSION_ID}/reports/`, () =>
        HttpResponse.json(
          { error: { code: 'not_found', message: 'Séance introuvable.' } },
          { status: 404 },
        ),
      ),
    )

    await expect(createSessionReport(SESSION_ID, 'csv')).rejects.toMatchObject({ status: 404 })
  })

  it('listReports : envoie athlete_id et page à la requête', async () => {
    let seenUrl = ''
    server.use(
      http.get(`${O}/api/v1/reports/`, ({ request }) => {
        seenUrl = request.url
        return HttpResponse.json({ count: 0, next: null, previous: null, results: [] })
      }),
    )

    const page = await listReports(ATHLETE_ID, 2)

    expect(page.count).toBe(0)
    expect(seenUrl).toContain(`athlete_id=${ATHLETE_ID}`)
    expect(new URL(seenUrl).searchParams.get('page')).toBe('2')
  })

  it('getReport : détail complet (statut, download_url, error)', async () => {
    server.use(
      http.get(`${O}/api/v1/reports/${REPORT_ID}/`, () =>
        HttpResponse.json(reportFixture({ status: 'failed', error: 'PDF indisponible.' })),
      ),
    )

    const report = await getReport(REPORT_ID)

    expect(report).toMatchObject({
      id: REPORT_ID,
      session_id: SESSION_ID,
      format: 'json',
      status: 'failed',
      error: 'PDF indisponible.',
    })
  })

  it('getReport : 404 indistinct (rapport inconnu ou invisible)', async () => {
    server.use(
      http.get(`${O}/api/v1/reports/${REPORT_ID}/`, () =>
        HttpResponse.json(
          { error: { code: 'not_found', message: 'Rapport introuvable.' } },
          { status: 404 },
        ),
      ),
    )

    await expect(getReport(REPORT_ID)).rejects.toMatchObject({ status: 404 })
  })
})
