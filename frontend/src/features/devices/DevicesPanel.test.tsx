import { http, HttpResponse } from 'msw'
import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'

import { TEST_API_ORIGIN } from '@/test/api-origin'
import { renderWithProviders } from '@/test/render'
import { server } from '@/test/server'

vi.stubEnv('VITE_API_BASE_URL', TEST_API_ORIGIN)

// Import dynamique APRÈS le stub : le client d’API résout l’origine au chargement du module.
const { DevicesPanel } = await import('./DevicesPanel')

const O = TEST_API_ORIGIN
const DEVICE_ID = 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee'
const MODEL_ID = '11111111-2222-4333-8444-555555555555'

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

function paginated(results: object[], next: string | null = null, previous: string | null = null) {
  return { count: results.length, next, previous, results }
}

function renderPanel() {
  return renderWithProviders([{ path: '*', element: <DevicesPanel /> }])
}

describe('DevicesPanel (F08)', () => {
  it('affiche la liste des capteurs : nom, modèle, série, statut et compteur', async () => {
    server.use(http.get(`${O}/api/v1/devices/`, () => HttpResponse.json(paginated([DEVICE]))))
    renderPanel()

    expect(await screen.findByText('EMG-DEMO-0001')).toBeInTheDocument()
    expect(screen.getByText('Capteur de démo')).toBeInTheDocument()
    expect(screen.getByText('Démo EMG — Prototype v1')).toBeInTheDocument()
    expect(screen.getByText('Actif')).toBeInTheDocument()
    expect(screen.getByText('1 capteur(s) visible(s)')).toBeInTheDocument()
  })

  it('filtre par statut : synchronisé avec l’URL et transmis au backend', async () => {
    const seen: string[] = []
    server.use(
      http.get(`${O}/api/v1/devices/`, ({ request }) => {
        seen.push(new URL(request.url).searchParams.get('status') ?? '(aucun)')
        return HttpResponse.json(paginated([DEVICE]))
      }),
    )
    const user = userEvent.setup()
    renderPanel()

    await screen.findByText('EMG-DEMO-0001')
    await user.click(screen.getByRole('combobox'))
    await user.click(await screen.findByRole('option', { name: 'Retiré' }))

    await waitFor(() => expect(seen).toContain('retired'))
  })

  it('aucun capteur : état vide orienté vers le relay (pas d’enregistrement côté app)', async () => {
    server.use(http.get(`${O}/api/v1/devices/`, () => HttpResponse.json(paginated([]))))
    renderPanel()

    // État vide : aucun bouton d’enregistrement (l’app est en lecture seule ;
    // le relay de capture enregistre les capteurs).
    expect(await screen.findByText('Aucun capteur détecté')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Enregistrer|Register/i })).not.toBeInTheDocument()
  })

  it('erreur de chargement : message + « Réessayer » relance la requête', async () => {
    server.use(
      http.get(`${O}/api/v1/devices/`, () =>
        HttpResponse.json({ detail: 'Erreur' }, { status: 500 }),
      ),
    )
    const user = userEvent.setup()
    renderPanel()

    expect(await screen.findByRole('alert')).toBeInTheDocument()
    server.use(http.get(`${O}/api/v1/devices/`, () => HttpResponse.json(paginated([DEVICE]))))
    await user.click(screen.getByRole('button', { name: 'Réessayer' }))

    expect(await screen.findByText('EMG-DEMO-0001')).toBeInTheDocument()
  })

  it('désactivation confirmée : DELETE envoyé puis liste actualisée (statut « retiré »)', async () => {
    const deletedPaths: string[] = []
    let isRetired = false
    server.use(
      http.get(`${O}/api/v1/devices/`, () =>
        HttpResponse.json(paginated([{ ...DEVICE, status: isRetired ? 'retired' : 'active' }])),
      ),
      http.delete(`${O}/api/v1/devices/:id/`, ({ request }) => {
        deletedPaths.push(new URL(request.url).pathname)
        isRetired = true
        return new HttpResponse(null, { status: 204 })
      }),
    )
    const user = userEvent.setup()
    renderPanel()

    await screen.findByText('EMG-DEMO-0001')
    await user.click(screen.getByRole('button', { name: 'Désactiver' }))

    // Confirmation explicite : la désactivation est définitive côté backend.
    const dialog = await screen.findByRole('dialog')
    expect(dialog).toHaveTextContent('Désactiver ce capteur ?')
    await user.click(screen.getByRole('button', { name: 'Désactiver le capteur' }))

    expect(deletedPaths).toEqual([`/api/v1/devices/${DEVICE_ID}/`])
    // L’invalidation recharge la liste : le badge passe « Retiré ».
    expect(await screen.findByText('Retiré')).toBeInTheDocument()
  })
})
