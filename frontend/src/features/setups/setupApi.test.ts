import { http, HttpResponse } from 'msw'
import { describe, expect, it, vi } from 'vitest'

import { TEST_API_ORIGIN } from '@/test/api-origin'
import { server } from '@/test/server'

vi.stubEnv('VITE_API_BASE_URL', TEST_API_ORIGIN)

// Imports dynamiques APRÈS le stub : le client d’API résout l’origine au chargement
// du module (un import statique de `@/api/client` créerait le client avant le stub).
const { ApiError } = await import('@/api/client')
const {
  buildChannelsForm,
  compareSetups,
  createNewVersion,
  createSetup,
  deleteSetup,
  getSetup,
  getSetupLineage,
  listCurrentSetups,
  replaceChannels,
  setupPhotoUrl,
  updateSetup,
} = await import('./setupApi')

const O = TEST_API_ORIGIN
const ATHLETE_ID = 'aa7e4d13-e2e3-4120-b839-9f19863cb8d8'
const SETUP_ID = '85420d48-93b0-4d33-8d3a-9652ff9cdf15'
const PARENT_ID = '77777777-7777-4777-8777-777777777777'

const MUSCLE_BICEPS = {
  id: 'a8a62e85-efe4-4921-9949-9491fe0ce57a',
  code: 'biceps_brachii',
  name: 'Biceps brachial',
}

const DEVICE_REF = {
  id: 'b4c256b0-3319-4f8c-88f8-e2f2c5db1ada',
  name: 'Capteur de démo',
  device_model: {
    id: '11111111-2222-4333-8444-555555555555',
    manufacturer: 'Démo EMG',
    name: 'Prototype v1',
  },
}

/** Réponse réelle observée sur le backend de démo : `parent` vaut `null` en v1. */
const SETUP_V1 = {
  id: SETUP_ID,
  athlete: { id: ATHLETE_ID, sport: 'Rugby' },
  name: 'Placement démo',
  version: 1,
  parent: null,
  placement_inherited_from_parent: false,
  detail_level: 'simple',
  is_current: true,
  is_used: false,
  notes: '',
  channels: [
    {
      id: 'c0000001-0000-4000-8000-000000000001',
      device: null,
      channel_id: 1,
      muscle: MUSCLE_BICEPS,
      side: 'left',
      position_x: null,
      position_y: null,
      body_view: null,
      position_note: '',
      inter_electrode_distance_mm: null,
      skin_prep_done: null,
      photo: null,
    },
    {
      id: 'c0000001-0000-4000-8000-000000000002',
      device: DEVICE_REF,
      channel_id: 2,
      muscle: MUSCLE_BICEPS,
      side: 'right',
      position_x: null,
      position_y: null,
      body_view: null,
      position_note: '',
      inter_electrode_distance_mm: null,
      skin_prep_done: null,
      photo: null,
    },
  ],
  editable: true,
  created_at: '2026-11-10T09:00:00Z',
  updated_at: '2026-11-10T09:00:00Z',
}

const SETUP_V2 = {
  ...SETUP_V1,
  id: '22222222-2222-4222-8222-222222222222',
  version: 2,
  parent: SETUP_ID,
  is_current: true,
  created_at: '2026-11-12T09:00:00Z',
}

function paginated(results: object[], next: string | null = null) {
  return { count: results.length, next, previous: null, results }
}

describe('setupApi (F09)', () => {
  it('listCurrentSetups : GET /athletes/{id}/setups/current/ avec la page demandée', async () => {
    let seenPage: string | null = null
    server.use(
      http.get(`${O}/api/v1/athletes/:athletePk/setups/current/`, ({ request }) => {
        seenPage = new URL(request.url).searchParams.get('page')
        return HttpResponse.json(paginated([SETUP_V1]))
      }),
    )

    const data = await listCurrentSetups(ATHLETE_ID, 2)

    expect(seenPage).toBe('2')
    expect(data.results).toHaveLength(1)
    expect(data.results[0].name).toBe('Placement démo')
  })

  it('getSetup : détail avec canaux', async () => {
    server.use(http.get(`${O}/api/v1/setups/:id/`, () => HttpResponse.json(SETUP_V1)))

    const setup = await getSetup(SETUP_ID)

    expect(setup.id).toBe(SETUP_ID)
    expect(setup.channels).toHaveLength(2)
  })

  it('createSetup : POST du corps (name, athlete, notes) vers /setups/', async () => {
    let seenBody: unknown = null
    server.use(
      http.post(`${O}/api/v1/setups/`, async ({ request }) => {
        seenBody = await request.json()
        return HttpResponse.json({ ...SETUP_V1, name: 'Biceps — position haute' }, { status: 201 })
      }),
    )

    const setup = await createSetup({
      name: 'Biceps — position haute',
      athlete: ATHLETE_ID,
      notes: 'Peau préparée',
    })

    expect(seenBody).toEqual({
      name: 'Biceps — position haute',
      athlete: ATHLETE_ID,
      notes: 'Peau préparée',
    })
    expect(setup.name).toBe('Biceps — position haute')
  })

  it('updateSetup : PATCH name/notes', async () => {
    let seenBody: unknown = null
    server.use(
      http.patch(`${O}/api/v1/setups/:id/`, async ({ request }) => {
        seenBody = await request.json()
        return HttpResponse.json({ ...SETUP_V1, name: 'Renommé', notes: 'Notes' })
      }),
    )

    const setup = await updateSetup(SETUP_ID, { name: 'Renommé', notes: 'Notes' })

    expect(seenBody).toEqual({ name: 'Renommé', notes: 'Notes' })
    expect(setup.name).toBe('Renommé')
  })

  it('deleteSetup : DELETE vers /setups/{id}/ (204)', async () => {
    server.use(
      http.delete(`${O}/api/v1/setups/:id/`, () => new HttpResponse(null, { status: 204 })),
    )

    await expect(deleteSetup(SETUP_ID)).resolves.toBeUndefined()
  })

  it('replaceChannels sans photo : PUT JSON avec la liste complète des canaux', async () => {
    let seenBody: unknown = null
    server.use(
      http.put(`${O}/api/v1/setups/:id/channels/`, async ({ request }) => {
        seenBody = await request.json()
        // Contrat réel du backend : tableau simple, jamais paginé.
        return HttpResponse.json([SETUP_V1.channels[0]])
      }),
    )

    const channels = await replaceChannels(SETUP_ID, [
      {
        device: null,
        channel_id: 1,
        muscle: MUSCLE_BICEPS.id,
        side: 'left',
      },
    ])

    expect(seenBody).toEqual({
      channels: [
        {
          device: null,
          channel_id: 1,
          muscle: MUSCLE_BICEPS.id,
          side: 'left',
          // Géométrie du placement visuel : envoyée dans les deux formats,
          // `null` quand le canal n'a pas été posé sur le schéma.
          position_x: null,
          position_y: null,
          body_view: null,
          position_note: '',
          inter_electrode_distance_mm: null,
          skin_prep_done: null,
        },
      ],
    })
    expect(channels).toHaveLength(1)
  })

  it('replaceChannels : la géométrie du placement visuel voyage (JSON et multipart)', async () => {
    let seenBody: unknown = null
    server.use(
      http.put(`${O}/api/v1/setups/:id/channels/`, async ({ request }) => {
        seenBody = await request.json()
        return HttpResponse.json([SETUP_V1.channels[0]])
      }),
    )

    await replaceChannels(SETUP_ID, [
      {
        channel_id: 1,
        muscle: MUSCLE_BICEPS.id,
        side: 'left',
        position_x: 0.42,
        position_y: 0.61,
        body_view: 'front',
      },
    ])

    expect(seenBody).toMatchObject({
      channels: [{ position_x: 0.42, position_y: 0.61, body_view: 'front' }],
    })

    // Multipart : les mêmes clés dans le formulaire indexé.
    const photo = new File(['fake-jpeg'], 'pose.jpg', { type: 'image/jpeg' })
    const form = buildChannelsForm([
      {
        channel_id: 1,
        muscle: MUSCLE_BICEPS.id,
        side: 'left',
        position_x: 0.42,
        position_y: 0.61,
        body_view: 'back',
        photo,
      },
    ])
    expect(form.get('channels[0][position_x]')).toBe('0.42')
    expect(form.get('channels[0][position_y]')).toBe('0.61')
    expect(form.get('channels[0][body_view]')).toBe('back')
  })

  it('buildChannelsForm : clés indexées channels[i][champ], champs vides omis, photo en File', () => {
    const photo = new File(['fake-jpeg'], 'pose.jpg', { type: 'image/jpeg' })
    const form = buildChannelsForm([
      {
        device: DEVICE_REF.id,
        channel_id: 3,
        muscle: MUSCLE_BICEPS.id,
        side: 'right',
        position_note: 'Point le plus saillant',
        inter_electrode_distance_mm: 20,
        skin_prep_done: true,
        photo,
      },
      // Canal minimaliste : device/note/distance/préparation omis du formulaire.
      { channel_id: 4, muscle: MUSCLE_BICEPS.id, side: 'left' },
    ])

    expect(form.get('channels[0][device]')).toBe(DEVICE_REF.id)
    expect(form.get('channels[0][channel_id]')).toBe('3')
    expect(form.get('channels[0][muscle]')).toBe(MUSCLE_BICEPS.id)
    expect(form.get('channels[0][side]')).toBe('right')
    expect(form.get('channels[0][position_note]')).toBe('Point le plus saillant')
    expect(form.get('channels[0][inter_electrode_distance_mm]')).toBe('20')
    expect(form.get('channels[0][skin_prep_done]')).toBe('true')
    const sentPhoto = form.get('channels[0][photo]')
    expect(sentPhoto).toBeInstanceOf(File)
    expect((sentPhoto as File).name).toBe('pose.jpg')

    expect(form.get('channels[1][channel_id]')).toBe('4')
    expect(form.get('channels[1][muscle]')).toBe(MUSCLE_BICEPS.id)
    expect(form.get('channels[1][side]')).toBe('left')
    expect(form.has('channels[1][device]')).toBe(false)
    expect(form.has('channels[1][position_note]')).toBe(false)
    expect(form.has('channels[1][inter_electrode_distance_mm]')).toBe(false)
    expect(form.has('channels[1][skin_prep_done]')).toBe(false)
    expect(form.has('channels[1][photo]')).toBe(false)
  })

  it('replaceChannels avec photo : PUT multipart, réponse en tableau simple', async () => {
    let seenContentType = ''
    server.use(
      http.put(`${O}/api/v1/setups/:id/channels/`, ({ request }) => {
        // Ne PAS lire le corps ici : la lecture d'un body multipart bloque sous
        // MSW/Node (undici). Le contrat du formulaire est couvert par
        // `buildChannelsForm` ; on vérifie seulement le format de transport.
        seenContentType = request.headers.get('content-type') ?? ''
        // Contrat réel du backend : tableau simple, jamais paginé.
        return HttpResponse.json([SETUP_V1.channels[0]])
      }),
    )

    const photo = new File(['fake-jpeg'], 'pose.jpg', { type: 'image/jpeg' })
    const channels = await replaceChannels(SETUP_ID, [
      { channel_id: 3, muscle: MUSCLE_BICEPS.id, side: 'right', photo },
    ])

    expect(seenContentType).toContain('multipart/form-data')
    expect(channels).toHaveLength(1)
  })

  it('createNewVersion : POST new-version avec placement_unchanged', async () => {
    let seenBody: unknown = null
    server.use(
      http.post(`${O}/api/v1/setups/:id/new-version/`, async ({ request }) => {
        seenBody = await request.json()
        return HttpResponse.json(SETUP_V2, { status: 201 })
      }),
    )

    const next = await createNewVersion(SETUP_ID, true)

    expect(seenBody).toEqual({ placement_unchanged: true })
    expect(next.version).toBe(2)
  })

  it('compareSetups : GET /setups/compare/?a=&b= (niveau + raisons du backend)', async () => {
    let seenParams: Record<string, string> = {}
    server.use(
      http.get(`${O}/api/v1/setups/compare/`, ({ request }) => {
        const url = new URL(request.url)
        seenParams = { a: url.searchParams.get('a') ?? '', b: url.searchParams.get('b') ?? '' }
        return HttpResponse.json({
          level: 'approximate',
          reasons: ['Distance inter-électrodes non renseignée sur un des placements.'],
        })
      }),
    )

    const comparison = await compareSetups(SETUP_ID, SETUP_V2.id)

    expect(seenParams).toEqual({ a: SETUP_ID, b: SETUP_V2.id })
    expect(comparison.level).toBe('approximate')
    expect(comparison.reasons).toHaveLength(1)
  })

  it('getSetupLineage : remonte la chaîne parent (v1 → v3), tolère parent null', async () => {
    const versions: Record<string, object> = {
      [SETUP_ID]: SETUP_V1,
      [SETUP_V2.id]: SETUP_V2,
      [PARENT_ID]: { ...SETUP_V2, id: PARENT_ID, version: 3, parent: SETUP_V2.id },
    }
    server.use(
      http.get(`${O}/api/v1/setups/:id/`, ({ request }) => {
        const id = new URL(request.url).pathname.replace(/\/+$/, '').split('/').pop() as string
        return HttpResponse.json(versions[id])
      }),
    )

    // v3 pointe vers v2, v2 vers v1 (parent null) : la chaîne s'arrête là.
    const chain = await getSetupLineage(PARENT_ID)

    expect(chain.map((v) => v.version)).toEqual([1, 2, 3])
  })

  it('setupPhotoUrl : chemin relatif servi sous /media/', () => {
    expect(setupPhotoUrl(null)).toBeNull()
    expect(setupPhotoUrl('')).toBeNull()
    expect(setupPhotoUrl('setups/photos/abc.jpg')).toBe('/media/setups/photos/abc.jpg')
    expect(setupPhotoUrl('/setups/photos/abc.jpg')).toBe('/media/setups/photos/abc.jpg')
  })

  it('erreurs du backend : code stable (name_taken, setup_frozen)', async () => {
    server.use(
      http.post(`${O}/api/v1/setups/`, () =>
        HttpResponse.json(
          { error: { code: 'name_taken', message: 'Un placement porte déjà ce nom.' } },
          { status: 409 },
        ),
      ),
      http.put(`${O}/api/v1/setups/:id/channels/`, () =>
        HttpResponse.json(
          { error: { code: 'setup_frozen', message: 'Setup utilisé par une séance.' } },
          { status: 409 },
        ),
      ),
    )

    await expect(
      createSetup({ name: 'Placement démo', athlete: ATHLETE_ID, notes: '' }),
    ).rejects.toMatchObject({
      code: 'name_taken',
      status: 409,
    })
    await expect(replaceChannels(SETUP_ID, [])).rejects.toBeInstanceOf(ApiError)
    const error = await replaceChannels(SETUP_ID, []).catch((e) => e)
    expect(error.code).toBe('setup_frozen')
  })
})
