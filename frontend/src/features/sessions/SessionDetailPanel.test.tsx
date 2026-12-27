import { http, HttpResponse } from 'msw'
import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'

import { Toaster } from '@/components/ui/sonner'
import { TEST_API_ORIGIN } from '@/test/api-origin'
import { renderWithProviders } from '@/test/render'
import { server } from '@/test/server'

vi.stubEnv('VITE_API_BASE_URL', TEST_API_ORIGIN)

// Import dynamique APRÈS le stub : le client d’API résout l’origine au chargement du module.
const { SessionDetailPanel } = await import('./SessionDetailPanel')

const O = TEST_API_ORIGIN
const SESSION_ID = 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee'
const ATHLETE_ID = '11111111-2222-4333-8444-555555555555'
const SETUP_ID = 'c0000000-aaaa-4bbb-8ccc-d00000000001'

const DETAIL_URL = `${O}/api/v1/sessions/${SESSION_ID}/`
const ANNOTATIONS_URL = `${O}/api/v1/sessions/${SESSION_ID}/annotations/`
const RUNS_URL = `${O}/api/v1/sessions/${SESSION_ID}/analytics/runs/`

const DEVICE_REF = {
  id: 'dev-1',
  name: 'Capteur démo',
  device_model: { id: 'model-1', manufacturer: 'Demo', name: 'EMG-X' },
}

/** Détail complet : séance terminée, placement déclaré, un appareil et un canal. */
function makeSession(overrides: Record<string, unknown> = {}) {
  return {
    id: SESSION_ID,
    athlete: { id: ATHLETE_ID, sport: 'Rugby' },
    session_type: 'training',
    setup: { id: SETUP_ID, name: 'Placement biceps', version: 2 },
    setup_declared: true,
    exercise: { id: 'ex-1', name: 'Curl biceps', movement_type: 'isolation' },
    workout: null,
    status: 'completed',
    source: 'mobile',
    protocol_version: 1,
    started_at: '2026-11-17T08:00:00Z',
    ended_at: '2026-11-17T08:42:00Z',
    calibration_type: null,
    created_at: '2026-11-17T07:55:00Z',
    warnings: [] as string[],
    notes: '',
    acquisition_config: null,
    channels: [
      {
        id: 'ch-1',
        device: DEVICE_REF,
        channel_id: 3,
        muscle: { id: 'mus-1', name: 'Biceps brachial', muscle_group: 'mg-1' },
        side: 'left',
        data_type: 'emg_raw',
        units: 'µV',
        calibration: null,
      },
    ],
    devices: [{ id: 'sd-1', device: DEVICE_REF, role: 'primary', clock_offset_ms: null }],
    annotations: [],
    editable: true,
    ...overrides,
  }
}

function paginatedAnnotations(results: unknown[] = []) {
  return { count: results.length, next: null, previous: null, results }
}

const DEVICE_DETAIL_URL = `${O}/api/v1/devices/dev-1/`

/** Capteur rapporté par le relay : en ligne, sans acquisition propre à la séance. */
function deviceDetailFixture(overrides: Record<string, unknown> = {}) {
  return {
    id: 'dev-1',
    owner_email: null,
    device_model: { id: 'model-1', manufacturer: 'Demo', name: 'EMG-X' },
    serial_number: 'SN-001',
    name: 'Capteur démo',
    firmware_version: '1.0.0',
    status: 'active',
    last_seen_at: '2026-11-17T08:01:00Z',
    calibration_defaults: null,
    created_at: '2026-11-16T08:00:00Z',
    updated_at: '2026-11-16T08:00:00Z',
    connected: true,
    battery_level: null,
    acquisition: null,
    ...overrides,
  }
}

/** Rendu du panneau + Toaster ; `initialEntry` permet de tester l'onglet via l'URL. */
function renderPanel(
  session: Record<string, unknown>,
  initialEntry = `/app/sessions/${SESSION_ID}`,
  deviceOverrides: Record<string, unknown> = {},
) {
  server.use(
    http.get(DETAIL_URL, () => HttpResponse.json(session)),
    http.get(ANNOTATIONS_URL, () => HttpResponse.json(paginatedAnnotations())),
    http.get(RUNS_URL, () => HttpResponse.json([])),
    http.get(DEVICE_DETAIL_URL, () => HttpResponse.json(deviceDetailFixture(deviceOverrides))),
  )
  return renderWithProviders(
    [
      {
        path: '*',
        element: (
          <>
            <SessionDetailPanel sessionId={SESSION_ID} />
            <Toaster />
          </>
        ),
      },
    ],
    { initialEntries: [initialEntry] },
  )
}

describe('SessionDetailPanel — résumé', () => {
  it('affiche métadonnées, placement (lien F09), appareils et canaux', async () => {
    renderPanel(makeSession())

    expect(await screen.findByText('Curl biceps')).toBeInTheDocument()
    expect(screen.getByText(/Placement biceps/)).toBeInTheDocument()
    // Lien vers le détail du placement (F09).
    const setupLink = screen.getByRole('link', { name: /Voir le placement/i })
    expect(setupLink).toHaveAttribute('href', `/app/setups?setup=${SETUP_ID}`)

    // Métadonnées : source, protocole, début.
    expect(screen.getByText('Application mobile')).toBeInTheDocument()
    expect(screen.getByText(/Protocole/)).toBeInTheDocument()

    // Appareils + rôle primaire.
    expect(screen.getByText('Capteur démo')).toBeInTheDocument()
    expect(screen.getByText('Primaire')).toBeInTheDocument()

    // Canaux : muscle, côté, type de donnée, unités.
    const table = screen.getByTestId('session-channels-table')
    expect(within(table).getByText('Biceps brachial')).toBeInTheDocument()
    expect(within(table).getByText('Gauche')).toBeInTheDocument()
    expect(within(table).getByText('EMG brut')).toBeInTheDocument()
    expect(within(table).getByText('µV')).toBeInTheDocument()
  })

  it('séance rattachée à un plan : entrée du lecteur guidé', async () => {
    renderPanel(makeSession({ status: 'created', workout: { id: 'wk-1', name: 'Haut du corps' } }))

    const runLink = await screen.findByRole('link', { name: /Lecteur guidé/ })
    expect(runLink).toHaveAttribute('href', `/app/sessions/${SESSION_ID}/run`)
  })

  it('séance terminée avec plan : entrée « Récapitulatif » vers le lecteur', async () => {
    renderPanel(makeSession({ workout: { id: 'wk-1', name: 'Haut du corps' } }))

    expect(await screen.findByRole('link', { name: /Récapitulatif/ })).toHaveAttribute(
      'href',
      `/app/sessions/${SESSION_ID}/run`,
    )
  })

  it('séance sans placement déclaré : avertissement + badge', async () => {
    renderPanel(
      makeSession({
        setup: null,
        setup_declared: false,
        warnings: ['setup_not_declared'],
        channels: [],
        devices: [],
      }),
    )

    expect(await screen.findByText(/non déclaré/i)).toBeInTheDocument()
    expect(
      screen.getByText(/comparaisons et le calcul des valeurs relatives seront limités/i),
    ).toBeInTheDocument()
    expect(screen.queryByRole('link', { name: /Voir le placement/i })).not.toBeInTheDocument()
  })
})

describe('SessionDetailPanel — actions d’état', () => {
  it('séance `created` : démarrer après confirmation (POST /start/)', async () => {
    const user = userEvent.setup()
    let startCalls = 0
    server.use(
      http.post(`${O}/api/v1/sessions/${SESSION_ID}/start/`, () => {
        startCalls += 1
        return HttpResponse.json(makeSession({ status: 'recording' }))
      }),
    )
    renderPanel(makeSession({ status: 'created', started_at: null, ended_at: null }))

    // Pas d'action « Terminer » sur une séance créée.
    expect(screen.queryByRole('button', { name: /Terminer/ })).not.toBeInTheDocument()

    await user.click(await screen.findByRole('button', { name: /Démarrer/ }))
    const dialog = await screen.findByRole('dialog')
    expect(within(dialog).getByText(/Démarrer la séance \?/)).toBeInTheDocument()

    await user.click(within(dialog).getByRole('button', { name: /Démarrer/ }))
    await waitFor(() => expect(startCalls).toBe(1), { timeout: 5000 })
    expect(
      await screen.findByText('Action effectuée.', undefined, { timeout: 5000 }),
    ).toBeInTheDocument()
  })

  it('transition invalide (409) : message dédié, jamais brut', async () => {
    const user = userEvent.setup()
    server.use(
      http.post(`${O}/api/v1/sessions/${SESSION_ID}/complete/`, () =>
        HttpResponse.json(
          {
            error: {
              code: 'conflict',
              message: 'Transition non autorisée : completed → completed',
            },
          },
          { status: 409 },
        ),
      ),
    )
    renderPanel(makeSession({ status: 'recording' }))

    await user.click(await screen.findByRole('button', { name: /Terminer/ }))
    const dialog = await screen.findByRole('dialog')
    await user.click(within(dialog).getByRole('button', { name: /Terminer/ }))

    expect(
      await screen.findByText(/pas possible dans l’état actuel/i, undefined, { timeout: 5000 }),
    ).toBeInTheDocument()
    expect(screen.queryByText(/Transition non autorisée/)).not.toBeInTheDocument()
  })

  it('séance terminée : aucune action d’état proposée', async () => {
    renderPanel(makeSession())
    await screen.findByText('Curl biceps')
    expect(screen.queryByRole('button', { name: /Démarrer/ })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Terminer/ })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Annuler la séance/ })).not.toBeInTheDocument()
  })

  it('séance non éditable : aucune action proposée', async () => {
    renderPanel(makeSession({ status: 'created', editable: false }))
    await screen.findByText('Curl biceps')
    expect(screen.queryByRole('button', { name: /Démarrer/ })).not.toBeInTheDocument()
  })
})

describe('SessionDetailPanel — acquisition (P19)', () => {
  it('séance enregistrement : « Mettre en pause » → POST /pause/ + toast', async () => {
    const user = userEvent.setup()
    let pauseCalls = 0
    server.use(
      http.post(`${O}/api/v1/sessions/${SESSION_ID}/pause/`, () => {
        pauseCalls += 1
        return HttpResponse.json(makeSession({ status: 'recording' }))
      }),
    )
    renderPanel(makeSession({ status: 'recording' }))

    const pauseButton = await screen.findByRole('button', { name: 'Pause' })
    await user.click(pauseButton)

    await waitFor(() => expect(pauseCalls).toBe(1), { timeout: 5000 })
    expect(
      await screen.findByText('Acquisition mise en pause.', undefined, { timeout: 5000 }),
    ).toBeInTheDocument()
  })

  it('acquisition paused côté relay : badge + « Reprendre » → POST /resume/', async () => {
    const user = userEvent.setup()
    let resumeCalls = 0
    server.use(
      http.post(`${O}/api/v1/sessions/${SESSION_ID}/resume/`, () => {
        resumeCalls += 1
        return HttpResponse.json(makeSession({ status: 'recording' }))
      }),
    )
    renderPanel(makeSession({ status: 'recording' }), `/app/sessions/${SESSION_ID}`, {
      acquisition: {
        state: 'paused',
        session_id: SESSION_ID,
        quality: { frames: 12, samples: 3, rate_hz: 256 },
      },
    })

    // Badge « Acquisition en pause » + bouton Reprendre.
    expect(await screen.findByText('Acquisition en pause')).toBeInTheDocument()
    const resumeButton = await screen.findByRole('button', { name: 'Reprendre' })
    await user.click(resumeButton)

    await waitFor(() => expect(resumeCalls).toBe(1), { timeout: 5000 })
    expect(
      await screen.findByText('Acquisition reprise.', undefined, { timeout: 5000 }),
    ).toBeInTheDocument()
  })

  it('acquisition enregistrée sur une AUTRE séance : pas de badge ni de champ (jamais usurpé)', async () => {
    renderPanel(makeSession({ status: 'recording' }), `/app/sessions/${SESSION_ID}`, {
      acquisition: {
        state: 'recording',
        session_id: 'autre-session-1',
        quality: null,
      },
    })

    // Pas de badge d’acquisition pour cette séance (le relay ne rapporte pas l’acquisition ici).
    await screen.findByText('Curl biceps')
    expect(screen.queryByTestId('acquisition-state')).not.toBeInTheDocument()
  })

  it('relay hors ligne : le bouton Pause reste, l’erreur est expliquée', async () => {
    const user = userEvent.setup()
    server.use(
      http.post(`${O}/api/v1/sessions/${SESSION_ID}/pause/`, () =>
        HttpResponse.json(
          {
            error: {
              code: 'sensor_offline',
              message: 'Le capteur de cette séance n’est pas en ligne.',
            },
          },
          { status: 409 },
        ),
      ),
    )
    renderPanel(makeSession({ status: 'recording' }))

    await user.click(await screen.findByRole('button', { name: 'Pause' }))

    expect(
      await screen.findByText(/Le relay ou le capteur est hors ligne/i, undefined, {
        timeout: 5000,
      }),
    ).toBeInTheDocument()
  })
})

describe('SessionDetailPanel — onglets', () => {
  it('onglet synchronisé avec l’URL (?tab=integrity)', async () => {
    renderPanel(makeSession(), `/app/sessions/${SESSION_ID}?tab=integrity`)
    expect(await screen.findByText(/Intégrité des données bientôt disponible/i)).toBeInTheDocument()
  })

  it('navigation entre onglets (Annotations → état vide)', async () => {
    const user = userEvent.setup()
    renderPanel(makeSession())
    await screen.findByText('Curl biceps')

    await user.click(screen.getByRole('tab', { name: /Annotations/ }))
    expect(await screen.findByText(/Aucune annotation/)).toBeInTheDocument()
  })
})

describe('SessionDetailPanel — états d’erreur', () => {
  it('404 : séance introuvable avec retour à la liste', async () => {
    server.use(
      http.get(DETAIL_URL, () =>
        HttpResponse.json(
          { error: { code: 'not_found', message: 'Séance introuvable.' } },
          { status: 404 },
        ),
      ),
    )
    renderWithProviders([{ path: '*', element: <SessionDetailPanel sessionId={SESSION_ID} /> }], {
      initialEntries: [`/app/sessions/${SESSION_ID}`],
    })

    expect(await screen.findByText('Séance introuvable')).toBeInTheDocument()
    expect(screen.getByText(/n’existe pas ou vous n’y avez pas accès/i)).toBeInTheDocument()
  })

  it('500 : état d’erreur avec « Réessayer »', async () => {
    server.use(
      http.get(DETAIL_URL, () =>
        HttpResponse.json(
          { error: { code: 'server_error', message: 'Erreur serveur.' } },
          { status: 500 },
        ),
      ),
    )
    renderWithProviders([{ path: '*', element: <SessionDetailPanel sessionId={SESSION_ID} /> }], {
      initialEntries: [`/app/sessions/${SESSION_ID}`],
    })

    expect(await screen.findByRole('button', { name: 'Réessayer' })).toBeInTheDocument()
  })
})
