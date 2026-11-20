import { http, HttpResponse } from 'msw'
import { describe, expect, it, vi } from 'vitest'

import { TEST_API_ORIGIN } from '@/test/api-origin'
import { server } from '@/test/server'

vi.stubEnv('VITE_API_BASE_URL', TEST_API_ORIGIN)

const {
  createDevice,
  getDevice,
  listDevices,
  listDeviceModels,
  modelCapabilities,
  modelConnectionTypes,
  retireDevice,
  updateDevice,
} = await import('./deviceApi')

const O = TEST_API_ORIGIN
const MODEL_ID = '11111111-2222-4333-8444-555555555555'
const DEVICE_ID = 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee'

/** Réponses réelles observées sur le backend de démo (modèle `prototype_v1`). */
const MODEL = {
  id: MODEL_ID,
  manufacturer: 'Démo EMG',
  name: 'Prototype v1',
  protocol_version: 1,
  connection_types: ['ble'],
  capabilities: {
    imu: false,
    sample_rates: [250, 500, 1000],
    resolution_bits: 16,
    emg_channels_max: 8,
  },
}

const DEVICE = {
  id: DEVICE_ID,
  owner_email: 'athlete@demo.local',
  device_model: MODEL,
  serial_number: 'EMG-DEMO-0001',
  name: 'Capteur de démo',
  firmware_version: '1.4.2',
  status: 'active' as const,
  last_seen_at: '2026-11-16T09:30:00Z',
  calibration_defaults: null,
  created_at: '2026-11-16T08:00:00Z',
  updated_at: '2026-11-16T08:00:00Z',
}

function paginated(results: object[]) {
  return { count: results.length, next: null, previous: null, results }
}

describe('deviceApi (F08)', () => {
  it('liste les capteurs visibles (paginée, filtres transmis au backend)', async () => {
    server.use(
      http.get(`${O}/api/v1/devices/`, ({ request }) => {
        const url = new URL(request.url)
        expect(url.searchParams.get('page')).toBe('2')
        expect(url.searchParams.get('status')).toBe('retired')
        return HttpResponse.json(paginated([DEVICE]))
      }),
    )

    const page = await listDevices(2, { status: 'retired' })

    expect(page.count).toBe(1)
    expect(page.results[0].serial_number).toBe('EMG-DEMO-0001')
  })

  it('enregistre un capteur (201) avec le corps réel modèle + série', async () => {
    server.use(
      http.post(`${O}/api/v1/devices/`, async ({ request }) => {
        const body = (await request.json()) as Record<string, unknown>
        expect(body).toEqual({
          device_model: MODEL_ID,
          serial_number: 'EMG-0042',
          name: 'Bras droit',
          firmware_version: '',
        })
        return HttpResponse.json({ ...DEVICE, serial_number: 'EMG-0042' }, { status: 201 })
      }),
    )

    const device = await createDevice({
      device_model: MODEL_ID,
      serial_number: 'EMG-0042',
      name: 'Bras droit',
      firmware_version: '',
    })

    expect(device.serial_number).toBe('EMG-0042')
  })

  it('numéro de série déjà enregistré : `conflict` (409) stable', async () => {
    server.use(
      http.post(`${O}/api/v1/devices/`, () =>
        HttpResponse.json(
          { error: { code: 'conflict', message: 'Numéro de série déjà enregistré.' } },
          { status: 409 },
        ),
      ),
    )

    await expect(
      createDevice({
        device_model: MODEL_ID,
        serial_number: 'EMG-DEMO-0001',
        name: '',
        firmware_version: '',
      }),
    ).rejects.toMatchObject({ status: 409, code: 'conflict' })
  })

  it('lit le détail d’un capteur', async () => {
    server.use(
      http.get(`${O}/api/v1/devices/:id/`, ({ request }) => {
        const url = new URL(request.url)
        expect(url.pathname).toBe(`/api/v1/devices/${DEVICE_ID}/`)
        return HttpResponse.json(DEVICE)
      }),
    )

    await expect(getDevice(DEVICE_ID)).resolves.toMatchObject({ name: 'Capteur de démo' })
  })

  it('met à jour nom / firmware (PATCH partiel)', async () => {
    server.use(
      http.patch(`${O}/api/v1/devices/:id/`, async ({ request }) => {
        const body = (await request.json()) as Record<string, unknown>
        expect(body).toEqual({ name: 'Capteur bras droit', firmware_version: '2.0.0' })
        return HttpResponse.json({ ...DEVICE, name: 'Capteur bras droit' })
      }),
    )

    const device = await updateDevice(DEVICE_ID, {
      name: 'Capteur bras droit',
      firmware_version: '2.0.0',
    })

    expect(device.name).toBe('Capteur bras droit')
  })

  it('désactive un capteur (DELETE, 204) — désactivation logique irréversible', async () => {
    server.use(
      http.delete(`${O}/api/v1/devices/:id/`, ({ request }) => {
        const url = new URL(request.url)
        expect(url.pathname).toBe(`/api/v1/devices/${DEVICE_ID}/`)
        return new HttpResponse(null, { status: 204 })
      }),
    )

    await expect(retireDevice(DEVICE_ID)).resolves.toBeUndefined()
  })

  it('liste le catalogue des modèles (lecture seule)', async () => {
    server.use(
      http.get(`${O}/api/v1/device-models/`, ({ request }) => {
        const url = new URL(request.url)
        expect(url.searchParams.get('page')).toBe('1')
        return HttpResponse.json(paginated([MODEL]))
      }),
    )

    const page = await listDeviceModels()

    expect(page.results[0].name).toBe('Prototype v1')
  })

  it('retype les capacités et connexions du modèle (schéma `unknown`)', () => {
    expect(modelCapabilities(MODEL as never)).toEqual({
      imu: false,
      sample_rates: [250, 500, 1000],
      resolution_bits: 16,
      emg_channels_max: 8,
    })
    expect(modelConnectionTypes(MODEL as never)).toEqual(['ble'])

    // Valeurs manquantes : affichage « — » côté UI.
    const bare = { id: MODEL_ID, manufacturer: '', name: '', protocol_version: 1 }
    expect(modelCapabilities(bare as never)).toEqual({})
    expect(modelConnectionTypes(bare as never)).toEqual([])
  })

  it('propage `forbidden` (403) : un coach sans scope `devices:read` ne voit rien', async () => {
    server.use(
      http.get(`${O}/api/v1/devices/`, () =>
        HttpResponse.json(
          { error: { code: 'forbidden', message: 'Accès refusé.' } },
          { status: 403 },
        ),
      ),
    )

    await expect(listDevices()).rejects.toMatchObject({ status: 403, code: 'forbidden' })
  })
})
