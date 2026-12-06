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
const { SessionCreateDialog } = await import('./SessionCreateDialog')

const O = TEST_API_ORIGIN

const ATHLETE_ID = 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee'
const SETUP_ID = 'c0000000-aaaa-4bbb-8ccc-d00000000001'
const DEVICE_ID = 'dev-1111-2222-3333-444444444444'
const MUSCLE_ID = 'mus-1111-2222-3333-444444444444'

const ATHLETE = {
  id: ATHLETE_ID,
  email: 'athlete@demo.local',
  date_of_birth: '1995-06-15',
  sport: 'Rugby',
  created_at: '2026-01-01T00:00:00Z',
  updated_at: '2026-01-01T00:00:00Z',
}

const SETUP = {
  id: SETUP_ID,
  athlete: { id: ATHLETE_ID, sport: 'Rugby' },
  name: 'Placement biceps',
  version: 2,
  parent: null,
  placement_inherited_from_parent: false,
  detail_level: 'simple',
  is_current: true,
  is_used: true,
  notes: '',
  channels: [],
  editable: true,
  created_at: '2026-11-10T09:00:00Z',
  updated_at: '2026-11-10T09:00:00Z',
}

const DEVICE = {
  id: DEVICE_ID,
  owner_email: null,
  device_model: {
    id: 'model-1',
    manufacturer: 'Demo',
    name: 'EMG-X',
    created_at: '2026-01-01T00:00:00Z',
    updated_at: '2026-01-01T00:00:00Z',
  },
  serial_number: 'SN-001',
  name: 'Capteur démo',
  firmware_version: '1.0',
  status: 'active',
  last_seen_at: null,
  created_at: '2026-01-01T00:00:00Z',
  updated_at: '2026-01-01T00:00:00Z',
  connected: true,
  battery_level: null,
  acquisition: null,
}

const MUSCLE = {
  id: MUSCLE_ID,
  code: 'biceps_brachii',
  name: 'Biceps brachial',
  latin_name: null,
  muscle_group: {
    id: 'mg-1',
    code: 'upper_arm_flexors',
    name: 'Fléchisseurs du bras',
    body_region: 'upper_limb',
  },
  region: '',
}

function paginated(results: unknown[] = []) {
  return { count: results.length, next: null, previous: null, results }
}

/** Séance créée (forme `SessionList` minimale pour le 201). */
const CREATED_SESSION = {
  id: 'new-session-1',
  athlete: { id: ATHLETE_ID, sport: 'Rugby' },
  session_type: 'training',
  setup: null,
  setup_declared: false,
  exercise: null,
  workout: null,
  status: 'created',
  source: 'mobile',
  protocol_version: 1,
  started_at: null,
  ended_at: null,
  calibration_type: null,
  created_at: '2026-11-17T09:00:00Z',
}

interface RenderOptions {
  onOpenChange?: () => void
  suggestedSetup?: Record<string, unknown> | null
  postHandler?: (body: Record<string, unknown>) => Response
  /** Capteur renvoyé par /devices/ (défaut : DEVICE en ligne). */
  device?: Record<string, unknown>
  /** Placement renvoyé par le catalogue courant (défaut : SETUP). */
  setup?: Record<string, unknown>
}

/**
 * Rendu du dialogue ouvert + les endpoints d'options (sportifs, placements,
 * exercices, plans, capteurs, muscles) et le POST de création.
 */
function renderDialog(options: RenderOptions = {}) {
  const onOpenChange = options.onOpenChange ?? vi.fn()
  let postedBody: Record<string, unknown> | undefined
  const setup = { ...SETUP, ...(options.setup ?? {}) }
  server.use(
    http.get(`${O}/api/v1/athletes/`, () => HttpResponse.json(paginated([ATHLETE]))),
    http.get(`${O}/api/v1/athletes/:pk/setups/current/`, () =>
      HttpResponse.json(paginated([setup])),
    ),
    http.get(`${O}/api/v1/exercises/`, () => HttpResponse.json(paginated([]))),
    http.get(`${O}/api/v1/workouts/`, () => HttpResponse.json(paginated([]))),
    http.get(`${O}/api/v1/devices/`, () =>
      HttpResponse.json(paginated([{ ...DEVICE, ...(options.device ?? {}) }])),
    ),
    http.get(`${O}/api/v1/muscles/`, () => HttpResponse.json(paginated([MUSCLE]))),
    http.get(`${O}/api/v1/muscle-groups/`, () => HttpResponse.json(paginated([]))),
    http.get(`${O}/api/v1/athletes/:pk/sessions/suggested-setup/`, () =>
      HttpResponse.json({ setup: options.suggestedSetup ?? null }),
    ),
    http.post(`${O}/api/v1/sessions/`, async ({ request }) => {
      postedBody = (await request.json()) as Record<string, unknown>
      const custom = options.postHandler?.(postedBody)
      // Le type du resolver est plus strict que `Response` ; les handlers ne
      // renvoient que des `HttpResponse`.
      return (custom ?? HttpResponse.json(CREATED_SESSION, { status: 201 })) as Response
    }),
  )

  renderWithProviders(
    [
      {
        path: '/',
        element: (
          <>
            <SessionCreateDialog open onOpenChange={onOpenChange} />
            <Toaster />
          </>
        ),
      },
    ],
    { initialEntries: ['/'] },
  )

  return {
    onOpenChange,
    get postedBody() {
      return postedBody
    },
  }
}

/** Ouvre le sélecteur du sportif et choisit l'athlète de démo. */
async function pickAthlete(user: ReturnType<typeof userEvent.setup>) {
  await user.click(await screen.findByRole('combobox', { name: 'Sportif' }))
  await user.click(await screen.findByRole('option', { name: 'Rugby' }))
}

describe('SessionCreateDialog — création', () => {
  it(
    'entraînement avec placement proposé : POST du payload, toast et fermeture',
    { timeout: 15000 },
    async () => {
      const user = userEvent.setup()
      const handle = renderDialog({
        suggestedSetup: { id: SETUP_ID, name: 'Placement biceps', version: 2 },
      })
      const { onOpenChange } = handle

      await pickAthlete(user)

      // Proposition « même placement que la dernière fois » affichée.
      const suggestion = await screen.findByRole('button', { name: /Utiliser ce placement/ })
      expect(
        within(suggestion.closest('div') as HTMLElement).getByText(/Placement biceps/),
      ).toBeInTheDocument()
      await user.click(suggestion)

      await user.click(screen.getByRole('button', { name: 'Créer la séance' }))
      expect(
        await screen.findByText('Séance créée.', undefined, { timeout: 5000 }),
      ).toBeInTheDocument()

      await waitFor(() => expect(handle.postedBody).toBeDefined(), { timeout: 5000 })
      expect(handle.postedBody).toMatchObject({
        athlete: ATHLETE_ID,
        session_type: 'training',
        setup: SETUP_ID,
        calibration_type: null,
        exercise: null,
        workout: null,
      })
      expect(onOpenChange).toHaveBeenCalledWith(false)
    },
  )

  it(
    'sans placement : un capteur hors ligne n’apparaît pas dans le choix',
    { timeout: 15000 },
    async () => {
      const user = userEvent.setup()
      renderDialog({ device: { connected: false } })

      await pickAthlete(user)

      // L’éditeur est visible (pas de placement) mais le capteur hors ligne disparaît.
      await user.click(await screen.findByRole('button', { name: 'Ajouter un canal' }))
      await user.click(screen.getByRole('combobox', { name: 'Appareil' }))

      // Aucun capteur en ligne : aucune option, message honnête.
      expect(await screen.findByText(/Aucun capteur en ligne/)).toBeInTheDocument()
    },
  )

  it('calibration sans placement : erreur de champ, pas d’appel', { timeout: 15000 }, async () => {
    const user = userEvent.setup()
    let postCalls = 0
    renderDialog({
      postHandler: () => {
        postCalls += 1
        return HttpResponse.json(CREATED_SESSION, { status: 201 })
      },
    })

    await pickAthlete(user)
    await user.click(screen.getByRole('radio', { name: 'Calibration' }))
    await user.click(screen.getByRole('button', { name: 'Créer la séance' }))

    // Règle croisée validée côté client (le backend reste l'autorité).
    expect(
      await screen.findByText('Une séance de calibration exige un placement.'),
    ).toBeInTheDocument()
    // Le type de calibration est demandé, avec son propre libellé.
    expect(screen.getByRole('combobox', { name: 'Type de calibration' })).toBeInTheDocument()
    expect(postCalls).toBe(0)
  })

  it('sans placement : canaux déclarés à la main dans le payload', { timeout: 15000 }, async () => {
    const user = userEvent.setup()
    const handle = renderDialog()

    await pickAthlete(user)

    // Pas de placement → l'éditeur de canaux est visible.
    await user.click(await screen.findByRole('button', { name: 'Ajouter un canal' }))
    await user.click(screen.getByRole('combobox', { name: 'Appareil' }))
    await user.click(await screen.findByRole('option', { name: 'Capteur démo' }))
    const channelId = screen.getByLabelText('N° de canal')
    await user.clear(channelId)
    await user.type(channelId, '3')
    await user.click(screen.getByRole('combobox', { name: 'Muscle' }))
    await user.click(await screen.findByRole('option', { name: 'Biceps brachial' }))

    await user.click(screen.getByRole('button', { name: 'Créer la séance' }))
    expect(
      await screen.findByText('Séance créée.', undefined, { timeout: 5000 }),
    ).toBeInTheDocument()

    await waitFor(() => expect(handle.postedBody).toBeDefined(), { timeout: 5000 })
    expect(handle.postedBody?.setup).toBeNull()
    // `side`/`data_type`/`units` reçoivent les valeurs par défaut du backend.
    expect(handle.postedBody?.channels).toEqual([
      {
        device: DEVICE_ID,
        channel_id: 3,
        muscle: MUSCLE_ID,
        side: 'na',
        data_type: 'emg_raw',
        units: '',
      },
    ])
  })

  it(
    'placement référençant un capteur hors ligne : alerte affichée',
    { timeout: 15000 },
    async () => {
      const user = userEvent.setup()
      renderDialog({
        device: { connected: false },
        setup: {
          channels: [
            {
              id: 'ch-1',
              device: { id: DEVICE_ID, name: 'Capteur démo' },
              channel_id: 1,
              muscle: { id: MUSCLE_ID, name: 'Biceps brachial' },
              side: 'na',
              position_note: '',
              inter_electrode_distance_mm: null,
              skin_prep_done: null,
              photo: null,
            },
          ],
        },
      })

      await pickAthlete(user)
      await user.click(await screen.findByRole('combobox', { name: 'Placement' }))
      await user.click(await screen.findByRole('option', { name: /Placement biceps/ }))

      const alert = await screen.findByRole('alert')
      expect(alert).toHaveTextContent('Capteur démo')
      expect(alert).toHaveTextContent(/hors ligne/)
    },
  )

  it('placement référençant un capteur en ligne : pas d’alerte', { timeout: 15000 }, async () => {
    const user = userEvent.setup()
    renderDialog({
      setup: {
        channels: [
          {
            id: 'ch-1',
            device: { id: DEVICE_ID, name: 'Capteur démo' },
            channel_id: 1,
            muscle: { id: MUSCLE_ID, name: 'Biceps brachial' },
            side: 'na',
            position_note: '',
            inter_electrode_distance_mm: null,
            skin_prep_done: null,
            photo: null,
          },
        ],
      },
    })

    await pickAthlete(user)
    await user.click(await screen.findByRole('combobox', { name: 'Placement' }))
    await user.click(await screen.findByRole('option', { name: /Placement biceps/ }))

    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })

  it('lignes de canaux incomplètes : message dédié, pas d’appel', { timeout: 15000 }, async () => {
    const user = userEvent.setup()
    let postCalls = 0
    renderDialog({
      postHandler: () => {
        postCalls += 1
        return HttpResponse.json(CREATED_SESSION, { status: 201 })
      },
    })

    await pickAthlete(user)
    await user.click(await screen.findByRole('button', { name: 'Ajouter un canal' }))
    // Muscle non choisi.
    await user.click(screen.getByRole('button', { name: 'Créer la séance' }))

    expect(
      await screen.findByText('Choisissez l’appareil du canal.', undefined, { timeout: 5000 }),
    ).toBeInTheDocument()
    expect(postCalls).toBe(0)
  })
})

describe('SessionCreateDialog — erreurs backend', () => {
  it('403 : message dédié (jamais brut)', { timeout: 15000 }, async () => {
    const user = userEvent.setup()
    renderDialog({
      postHandler: () =>
        HttpResponse.json(
          { error: { code: 'forbidden', message: 'Accès refusé.' } },
          { status: 403 },
        ),
    })

    await pickAthlete(user)
    await user.click(screen.getByRole('button', { name: 'Créer la séance' }))

    expect(
      await screen.findByText(/pas le droit de créer une séance/i, undefined, { timeout: 5000 }),
    ).toBeInTheDocument()
    expect(screen.queryByText('Accès refusé.')).not.toBeInTheDocument()
  })

  it('400 : erreur de champ rattachée au champ concerné', { timeout: 15000 }, async () => {
    const user = userEvent.setup()
    renderDialog({
      postHandler: () =>
        HttpResponse.json(
          {
            error: {
              code: 'validation',
              message: 'Données invalides.',
              details: { athlete: ['Ce sportif n’existe pas.'] },
            },
          },
          { status: 400 },
        ),
    })

    await pickAthlete(user)
    await user.click(screen.getByRole('button', { name: 'Créer la séance' }))

    expect(
      await screen.findByText('Ce sportif n’existe pas.', undefined, { timeout: 5000 }),
    ).toBeInTheDocument()
  })
})
