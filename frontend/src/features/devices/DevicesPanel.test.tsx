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
  temporary: false,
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
  connected: true,
  battery_level: null,
  acquisition: null,
}

function paginated(results: object[], next: string | null = null, previous: string | null = null) {
  return { count: results.length, next, previous, results }
}

function renderPanel() {
  return renderWithProviders([{ path: '*', element: <DevicesPanel /> }])
}

describe('DevicesPanel — connexion / état d’acquisition (P19)', () => {
  it('capteur en ligne : badge « En ligne » + batterie/acquisition affichés', async () => {
    const online = {
      ...DEVICE,
      battery_level: 87,
      acquisition: {
        state: 'recording',
        session_id: 's-1',
        quality: { frames: 10, samples: 2, rate_hz: 250 },
      },
    }
    server.use(http.get(`${O}/api/v1/devices/`, () => HttpResponse.json(paginated([online]))))
    renderPanel()

    expect(await screen.findByTestId('device-online')).toBeInTheDocument()
    expect(screen.getAllByText('87 %').length).toBeGreaterThan(0)
    expect(screen.getAllByText('Enregistrement').length).toBeGreaterThan(0)
  })

  it('capteur hors ligne : badge « Hors ligne » + actions désactivées', async () => {
    const offline = { ...DEVICE, connected: false, battery_level: null, acquisition: null }
    server.use(http.get(`${O}/api/v1/devices/`, () => HttpResponse.json(paginated([offline]))))
    renderPanel()

    expect(await screen.findByTestId('device-offline')).toBeInTheDocument()
    // Le détail et la désactivation sont désactivés — capteur jamais actionnable hors ligne.
    expect(screen.getByRole('button', { name: 'Détail' })).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Désactiver' })).toBeDisabled()
  })

  it('capteur hors ligne : le badge reste honnête même sans jamais être vu', async () => {
    const never = { ...DEVICE, last_seen_at: null, connected: false }
    server.use(http.get(`${O}/api/v1/devices/`, () => HttpResponse.json(paginated([never]))))
    renderPanel()

    expect(await screen.findByText('Jamais connecté')).toBeInTheDocument()
    expect(screen.getByTestId('device-offline')).toBeInTheDocument()
  })
})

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

  it('capteur temporaire (P08) : badge + série « — » — jamais inventée', async () => {
    const temporaryDevice = {
      ...DEVICE,
      name: 'Capteur de test',
      serial_number: null,
      device_model: { ...MODEL, temporary: true },
    }
    server.use(
      http.get(`${O}/api/v1/devices/`, () => HttpResponse.json(paginated([temporaryDevice]))),
    )
    renderPanel()

    // La série absente s’affiche « — » : aucun numéro de série n’est inventé.
    expect(await screen.findByText('Capteur de test')).toBeInTheDocument()
    expect(await screen.findAllByText('—')).not.toHaveLength(0)
    expect(screen.queryByText('EMG-DEMO-0001')).not.toBeInTheDocument()
    // Badge « capteur temporaire » présent (modèle marqué temporary).
    expect(screen.getAllByText('Capteur temporaire (test)').length).toBeGreaterThan(0)
  })

  it('capteur temporaire : le détail indique honnêtement l’absence de série', async () => {
    const temporaryDevice = {
      ...DEVICE,
      name: 'Capteur de test',
      serial_number: null,
      device_model: { ...MODEL, temporary: true },
    }
    server.use(
      http.get(`${O}/api/v1/devices/`, () => HttpResponse.json(paginated([temporaryDevice]))),
    )
    const user = userEvent.setup()
    renderPanel()

    await screen.findByText('Capteur de test')
    await user.click(screen.getByRole('button', { name: 'Détail' }))

    const dialog = await screen.findByRole('dialog')
    expect(dialog).toHaveTextContent('Capteur temporaire (test)')
    expect(dialog).toHaveTextContent(/sans numéro de série/)
    // La série reste affichée « — » et jamais inventée.
    expect(dialog).toHaveTextContent('—')
    expect(dialog).not.toHaveTextContent('EMG-DEMO-0001')
  })
})
