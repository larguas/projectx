import { http, HttpResponse } from 'msw'
import { describe, expect, it, vi } from 'vitest'

import { TEST_API_ORIGIN } from '@/test/api-origin'
import { server } from '@/test/server'

vi.stubEnv('VITE_API_BASE_URL', TEST_API_ORIGIN)

const {
  cancelSession,
  completeSession,
  createAnnotation,
  createSession,
  deleteAnnotation,
  getSession,
  getSuggestedSetup,
  listAnnotations,
  listSessions,
  replaceSessionChannels,
  startSession,
  updateAnnotation,
} = await import('./sessionApi')

const O = TEST_API_ORIGIN
const SESSION_ID = 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee'
const ATHLETE_ID = '11111111-2222-4333-8444-555555555555'
const SETUP_ID = '22222222-3333-4444-8555-666666666666'
const DEVICE_ID = 'b4c256b0-3319-4f8c-88f8-e2f2c5db1ada'
const MUSCLE_ID = 'a8a62e85-efe4-4921-9949-9491fe0ce57a'
const ANNOTATION_ID = 'cccccccc-dddd-4eee-8fff-gggggggggggg'

/** Séance de liste conforme au schéma généré (`SessionList`). */
const SESSION_LIST_ROW = {
  id: SESSION_ID,
  athlete: { id: ATHLETE_ID, sport: 'Rugby' },
  session_type: 'training',
  setup: { id: SETUP_ID, name: 'Placement démo', version: 1 },
  setup_declared: true,
  exercise: null,
  workout: null,
  status: 'created',
  source: 'mobile',
  protocol_version: 1,
  started_at: null,
  ended_at: null,
  calibration_type: null,
  created_at: '2026-11-17T08:00:00Z',
  warnings: [],
}

const SESSION_DETAIL = {
  ...SESSION_LIST_ROW,
  notes: '',
  acquisition_config: {},
  channels: [
    {
      id: 'channel-1',
      device: {
        id: DEVICE_ID,
        name: 'Capteur démo',
        device_model: { id: 'm-1', manufacturer: 'EMG Co', name: 'Flex 8' },
      },
      channel_id: 1,
      muscle: { id: MUSCLE_ID, name: 'Biceps brachial', muscle_group: 'upper_arm' },
      side: 'left',
      data_type: 'emg_raw',
      units: 'uV',
      calibration: null,
    },
  ],
  devices: [
    {
      id: 'dev-1',
      device: {
        id: DEVICE_ID,
        name: 'Capteur démo',
        device_model: { id: 'm-1', manufacturer: 'EMG Co', name: 'Flex 8' },
      },
      role: 'primary',
      clock_offset_ms: null,
    },
  ],
  annotations: [],
  editable: true,
}

const ANNOTATION = {
  id: ANNOTATION_ID,
  kind: 'note',
  offset_ms: 1200,
  text: 'Bonne série',
  metadata: {},
  created_at: '2026-11-17T08:05:00Z',
}

function paginated(results: object[]) {
  return { count: results.length, next: null, previous: null, results }
}

describe('sessionApi (F10)', () => {
  it('liste les séances visibles avec filtres et pagination', async () => {
    server.use(
      http.get(`${O}/api/v1/sessions/`, ({ request }) => {
        const url = new URL(request.url)
        expect(url.searchParams.get('page')).toBe('2')
        expect(url.searchParams.get('status')).toBe('completed')
        expect(url.searchParams.get('setup_declared')).toBe('false')
        return HttpResponse.json(paginated([SESSION_LIST_ROW]))
      }),
    )

    const page = await listSessions(2, { status: 'completed', setup_declared: false })

    expect(page.count).toBe(1)
    expect(page.results[0].id).toBe(SESSION_ID)
  })

  it('liste sans filtres (page par défaut)', async () => {
    server.use(
      http.get(`${O}/api/v1/sessions/`, ({ request }) => {
        const url = new URL(request.url)
        expect(url.searchParams.get('page')).toBe('1')
        expect(url.searchParams.get('status')).toBeNull()
        return HttpResponse.json(paginated([]))
      }),
    )

    const page = await listSessions()
    expect(page.results).toEqual([])
  })

  it('liste avec tri serveur (`sort_by` + `order`)', async () => {
    server.use(
      http.get(`${O}/api/v1/sessions/`, ({ request }) => {
        const url = new URL(request.url)
        expect(url.searchParams.get('sort_by')).toBe('started_at')
        expect(url.searchParams.get('order')).toBe('desc')
        return HttpResponse.json(paginated([SESSION_LIST_ROW]))
      }),
    )

    const page = await listSessions(1, { sort_by: 'started_at', order: 'desc' })
    expect(page.count).toBe(1)
  })

  it('lit le détail d’une séance (canaux, appareils, annotations, editable)', async () => {
    server.use(
      http.get(`${O}/api/v1/sessions/:id/`, ({ request }) => {
        const url = new URL(request.url)
        expect(url.pathname).toBe(`/api/v1/sessions/${SESSION_ID}/`)
        return HttpResponse.json(SESSION_DETAIL)
      }),
    )

    await expect(getSession(SESSION_ID)).resolves.toMatchObject({
      editable: true,
      channels: [{ channel_id: 1 }],
    })
  })

  it('renvoie `not_found` (404) pour une séance invisible', async () => {
    server.use(
      http.get(`${O}/api/v1/sessions/:id/`, () =>
        HttpResponse.json(
          { error: { code: 'not_found', message: 'Ressource introuvable.' } },
          { status: 404 },
        ),
      ),
    )

    await expect(getSession(SESSION_ID)).rejects.toMatchObject({ status: 404, code: 'not_found' })
  })

  it('crée une séance (201) avec setup (défauts `source`/`protocol_version`/`notes`)', async () => {
    server.use(
      http.post(`${O}/api/v1/sessions/`, async ({ request }) => {
        const body = (await request.json()) as Record<string, unknown>
        expect(body).toEqual({
          athlete: ATHLETE_ID,
          session_type: 'training',
          setup: SETUP_ID,
          source: 'mobile',
          protocol_version: 1,
          notes: '',
        })
        return HttpResponse.json(SESSION_LIST_ROW, { status: 201 })
      }),
    )

    await expect(
      createSession({ athlete: ATHLETE_ID, session_type: 'training', setup: SETUP_ID }),
    ).resolves.toMatchObject({
      id: SESSION_ID,
    })
  })

  it('crée une séance sans placement (avertissement `setup_not_declared`)', async () => {
    server.use(
      http.post(`${O}/api/v1/sessions/`, async ({ request }) => {
        const body = (await request.json()) as Record<string, unknown>
        expect(body).toMatchObject({ athlete: ATHLETE_ID, session_type: 'test', setup: null })
        return HttpResponse.json(
          {
            ...SESSION_LIST_ROW,
            setup: null,
            setup_declared: false,
            warnings: ['setup_not_declared'],
          },
          { status: 201 },
        )
      }),
    )

    const created = await createSession({ athlete: ATHLETE_ID, session_type: 'test', setup: null })
    expect(created.setup_declared).toBe(false)
    expect(created.warnings).toEqual(['setup_not_declared'])
  })

  it('création de calibration sans `calibration_type` refusée (400, erreurs par champ)', async () => {
    server.use(
      http.post(`${O}/api/v1/sessions/`, () =>
        HttpResponse.json(
          {
            error: {
              code: 'validation',
              message: 'Données invalides.',
              details: {
                calibration_type: ['Une séance de calibration exige un ``calibration_type``.'],
              },
            },
          },
          { status: 400 },
        ),
      ),
    )

    await expect(
      createSession({ athlete: ATHLETE_ID, session_type: 'calibration', setup: SETUP_ID }),
    ).rejects.toMatchObject({ status: 400, code: 'validation' })
  })

  it('démarrage : `created` → `recording` (200)', async () => {
    server.use(
      http.post(`${O}/api/v1/sessions/:id/start/`, ({ request }) => {
        const url = new URL(request.url)
        expect(url.pathname).toBe(`/api/v1/sessions/${SESSION_ID}/start/`)
        return HttpResponse.json({
          ...SESSION_DETAIL,
          status: 'recording',
          started_at: '2026-11-17T08:10:00Z',
        })
      }),
    )

    await expect(startSession(SESSION_ID)).resolves.toMatchObject({ status: 'recording' })
  })

  it('transition invalide refusée (409 `conflict`)', async () => {
    server.use(
      http.post(`${O}/api/v1/sessions/:id/start/`, () =>
        HttpResponse.json(
          {
            error: {
              code: 'conflict',
              message: 'Transition d’état invalide : created → start (séance déjà terminée).',
            },
          },
          { status: 409 },
        ),
      ),
    )

    await expect(startSession(SESSION_ID)).rejects.toMatchObject({ status: 409, code: 'conflict' })
  })

  it('termine une séance (`recording` → `completed`)', async () => {
    server.use(
      http.post(`${O}/api/v1/sessions/:id/complete/`, () =>
        HttpResponse.json({
          ...SESSION_DETAIL,
          status: 'completed',
          ended_at: '2026-11-17T08:20:00Z',
        }),
      ),
    )

    await expect(completeSession(SESSION_ID)).resolves.toMatchObject({ status: 'completed' })
  })

  it('annule une séance (`created` → `cancelled`)', async () => {
    server.use(
      http.post(`${O}/api/v1/sessions/:id/cancel/`, () =>
        HttpResponse.json({ ...SESSION_DETAIL, status: 'cancelled' }),
      ),
    )

    await expect(cancelSession(SESSION_ID)).resolves.toMatchObject({ status: 'cancelled' })
  })

  it('remplace les canaux (défauts `side`/`data_type`/`units`, réponse typée)', async () => {
    server.use(
      http.put(`${O}/api/v1/sessions/:id/channels/`, async ({ request }) => {
        const url = new URL(request.url)
        expect(url.pathname).toBe(`/api/v1/sessions/${SESSION_ID}/channels/`)
        const body = (await request.json()) as Record<string, unknown>
        expect(body).toEqual({
          channels: [
            {
              device: DEVICE_ID,
              channel_id: 1,
              muscle: MUSCLE_ID,
              side: 'na',
              data_type: 'emg_raw',
              units: '',
            },
          ],
        })
        return HttpResponse.json(SESSION_DETAIL.channels)
      }),
    )

    const channels = await replaceSessionChannels(SESSION_ID, [
      { device: DEVICE_ID, channel_id: 1, muscle: MUSCLE_ID },
    ])
    expect(channels).toMatchObject([{ channel_id: 1, side: 'left', data_type: 'emg_raw' }])
  })

  it('liste les annotations triées par `offset_ms`', async () => {
    server.use(
      http.get(`${O}/api/v1/sessions/:id/annotations/`, ({ request }) => {
        const url = new URL(request.url)
        expect(url.pathname).toBe(`/api/v1/sessions/${SESSION_ID}/annotations/`)
        return HttpResponse.json(paginated([ANNOTATION]))
      }),
    )

    const page = await listAnnotations(SESSION_ID)
    expect(page.results[0].kind).toBe('note')
  })

  it('crée une annotation (201)', async () => {
    server.use(
      http.post(`${O}/api/v1/sessions/:id/annotations/`, async ({ request }) => {
        const body = (await request.json()) as Record<string, unknown>
        expect(body).toEqual({ kind: 'set_start', offset_ms: 0, text: '' })
        return HttpResponse.json(ANNOTATION, { status: 201 })
      }),
    )

    await expect(
      createAnnotation(SESSION_ID, { kind: 'set_start', offset_ms: 0 }),
    ).resolves.toMatchObject({
      id: ANNOTATION_ID,
    })
  })

  it('annotation refusée sur séance annulée (409 `conflict`)', async () => {
    server.use(
      http.post(`${O}/api/v1/sessions/:id/annotations/`, () =>
        HttpResponse.json(
          { error: { code: 'conflict', message: 'Annotations refusées : la séance est annulée.' } },
          { status: 409 },
        ),
      ),
    )

    await expect(
      createAnnotation(SESSION_ID, { kind: 'note', offset_ms: 1 }),
    ).rejects.toMatchObject({
      status: 409,
      code: 'conflict',
    })
  })

  it('annotation refusée sans droit d’écriture (403 `forbidden`)', async () => {
    server.use(
      http.post(`${O}/api/v1/sessions/:id/annotations/`, () =>
        HttpResponse.json(
          { error: { code: 'forbidden', message: 'Accès refusé.' } },
          { status: 403 },
        ),
      ),
    )

    await expect(
      createAnnotation(SESSION_ID, { kind: 'note', offset_ms: 1 }),
    ).rejects.toMatchObject({
      status: 403,
      code: 'forbidden',
    })
  })

  it('met à jour une annotation (PATCH partiel)', async () => {
    server.use(
      http.patch(`${O}/api/v1/sessions/:id/annotations/:aid/`, async ({ request }) => {
        const url = new URL(request.url)
        expect(url.pathname).toBe(`/api/v1/sessions/${SESSION_ID}/annotations/${ANNOTATION_ID}/`)
        const body = (await request.json()) as Record<string, unknown>
        expect(body).toEqual({ text: 'Texte corrigé' })
        return HttpResponse.json({ ...ANNOTATION, text: 'Texte corrigé' })
      }),
    )

    await expect(
      updateAnnotation(SESSION_ID, ANNOTATION_ID, { text: 'Texte corrigé' }),
    ).resolves.toMatchObject({
      text: 'Texte corrigé',
    })
  })

  it('supprime une annotation (204)', async () => {
    server.use(
      http.delete(`${O}/api/v1/sessions/:id/annotations/:aid/`, ({ request }) => {
        const url = new URL(request.url)
        expect(url.pathname).toBe(`/api/v1/sessions/${SESSION_ID}/annotations/${ANNOTATION_ID}/`)
        return new HttpResponse(null, { status: 204 })
      }),
    )

    await expect(deleteAnnotation(SESSION_ID, ANNOTATION_ID)).resolves.toBeUndefined()
  })

  it('lit le placement suggéré (dernière séance du sportif)', async () => {
    server.use(
      http.get(`${O}/api/v1/athletes/:athlete_pk/sessions/suggested-setup/`, ({ request }) => {
        const url = new URL(request.url)
        expect(url.pathname).toBe(`/api/v1/athletes/${ATHLETE_ID}/sessions/suggested-setup/`)
        return HttpResponse.json({ setup: { id: SETUP_ID, name: 'Placement démo', version: 2 } })
      }),
    )

    await expect(getSuggestedSetup(ATHLETE_ID)).resolves.toMatchObject({
      setup: { id: SETUP_ID, version: 2 },
    })
  })

  it('placement suggéré : rien à proposer (`setup` null)', async () => {
    server.use(
      http.get(`${O}/api/v1/athletes/:athlete_pk/sessions/suggested-setup/`, () =>
        HttpResponse.json({ setup: null }),
      ),
    )

    await expect(getSuggestedSetup(ATHLETE_ID)).resolves.toMatchObject({ setup: null })
  })
})
