import { http, HttpResponse, type HttpHandler } from 'msw'
import { act, fireEvent, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'

import { TEST_API_ORIGIN } from '@/test/api-origin'
import { renderWithProviders } from '@/test/render'
import { server } from '@/test/server'

vi.stubEnv('VITE_API_BASE_URL', TEST_API_ORIGIN)

// Import dynamique APRÈS le stub : le client d’API résout l’origine au chargement du module.
const { ImportWizard } = await import('./ImportWizard')

const O = TEST_API_ORIGIN
const ATHLETE_ID = 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee'
const JOB_ID = 'b0000000-aaaa-4bbb-8ccc-d00000000001'
const SESSION_ID = 'c0000000-cccc-4ddd-8eee-ffffffffffff'

/** Spécification du format v1 (forme `ImportFormat` du schéma généré). */
const FORMAT = {
  version: '1',
  encoding: 'utf-8',
  separators: [';', ','],
  line_endings: ['\n'],
  timestamp_columns: ['timestamp', 'time', 't'],
  timestamp_formats: ['iso8601'],
  rules: ['Une ligne par échantillon.', 'La première ligne est un en-tête.'],
  max_file_bytes: 5_242_880,
  file_extension: '.csv',
  data_types: ['emg_raw', 'emg_rectified', 'emg_envelope', 'imu_accel', 'imu_gyro'],
  example: 'timestamp;ch1\n2026-01-01T10:00:00Z;1.0',
}

const CSV = [
  'timestamp;ch1;ch2',
  '2026-01-01T10:00:00Z;1.0;2.0',
  '2026-01-01T10:00:00.001;1.1;2.1',
].join('\n')

const ATHLETE = {
  id: ATHLETE_ID,
  email: null,
  display_name: 'Camille Test',
  date_of_birth: '1995-06-15',
  sport: 'Rugby',
  created_at: '2026-01-01T00:00:00Z',
  updated_at: '2026-01-01T00:00:00Z',
}

const DEVICE = {
  id: 'dev-1111-2222-3333-444444444444',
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
}

const SETUP = {
  id: 'c0000000-aaaa-4bbb-8ccc-d00000000001',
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

function paginated(results: unknown[] = []) {
  return { count: results.length, next: null, previous: null, results }
}

/** Rendu de l'assistant + endpoints d'options (format, sportifs, capteurs, placements). */
function renderWizard(options: { maxFileBytes?: number } = {}) {
  const format = { ...FORMAT, max_file_bytes: options.maxFileBytes ?? FORMAT.max_file_bytes }
  server.use(
    http.get(`${O}/api/v1/imports/format/`, () => HttpResponse.json(format)),
    http.get(`${O}/api/v1/athletes/`, () => HttpResponse.json(paginated([ATHLETE]))),
    http.get(`${O}/api/v1/devices/`, () => HttpResponse.json(paginated([DEVICE]))),
    http.get(`${O}/api/v1/athletes/:pk/setups/current/`, () =>
      HttpResponse.json(paginated([SETUP])),
    ),
  )
  return renderWithProviders([{ path: '/', element: <ImportWizard /> }], { initialEntries: ['/'] })
}

/** Dépose un fichier dans l'input caché (voie clavier : bouton « Choisir »). */
async function pickFile(container: HTMLElement, file: File) {
  // Attend que le format soit chargé (la zone de dépôt n'existe qu'après).
  await screen.findByText('Glissez votre fichier CSV ici')
  const input = container.querySelector('input[type="file"]') as HTMLInputElement
  fireEvent.change(input, { target: { files: [file] } })
}

/** Passe de l'étape 1 à l'étape 2. */
async function goToMapping(user: ReturnType<typeof userEvent.setup>) {
  await user.click(await screen.findByRole('button', { name: 'Continuer' }))
  expect(screen.getByRole('list', { name: 'Étape 2 sur 3' })).toBeInTheDocument()
}

/** Remplit l'étape 2 (sportif + fréquence) et passe à l'étape 3. */
async function goToSubmit(user: ReturnType<typeof userEvent.setup>) {
  await user.click(await screen.findByRole('combobox', { name: 'Sportif' }))
  await user.click(await screen.findByRole('option', { name: 'Camille Test' }))
  await user.type(screen.getByLabelText("Fréquence d'échantillonnage (Hz)"), '100')
  await user.click(screen.getByRole('button', { name: 'Continuer' }))
  expect(screen.getByRole('list', { name: 'Étape 3 sur 3' })).toBeInTheDocument()
}

describe('ImportWizard — étape 1 « Fichier » (F17)', () => {
  it(
    'affiche l’aperçu local des premières lignes après sélection',
    { timeout: 15000 },
    async () => {
      const user = userEvent.setup()
      const { container } = renderWizard()

      await pickFile(container, new File([CSV], 'session.csv'))

      expect(await screen.findByText('Fichier sélectionné : session.csv')).toBeInTheDocument()
      // Aperçu limité aux premières lignes (lecture de 64 Ko max).
      const preview = screen.getByText(/timestamp;ch1;ch2/)
      expect(preview).toBeInTheDocument()
      // L'avancement est débloqué.
      expect(screen.getByRole('button', { name: 'Continuer' })).toBeEnabled()

      await goToMapping(user)
      expect(screen.getByText('Colonne horodatage détectée : timestamp')).toBeInTheDocument()
    },
  )

  it(
    'rejette une extension non CSV (règle du format, jamais en dur)',
    { timeout: 15000 },
    async () => {
      const { container } = renderWizard()

      await pickFile(container, new File([CSV], 'notes.txt'))

      expect(await screen.findByText("L'extension doit être .csv.")).toBeInTheDocument()
      expect(screen.getByRole('button', { name: 'Continuer' })).toBeDisabled()
    },
  )

  it(
    'rejette un fichier au-delà de `max_file_bytes` (valeur du format)',
    { timeout: 15000 },
    async () => {
      const { container } = renderWizard({ maxFileBytes: 10 })

      await pickFile(container, new File([CSV], 'session.csv'))

      expect(
        await screen.findByText('Le fichier dépasse la taille maximale de 10 o.'),
      ).toBeInTheDocument()
      expect(screen.getByRole('button', { name: 'Continuer' })).toBeDisabled()
    },
  )

  it('affiche le format attendu : règles + exemple copiable', { timeout: 15000 }, async () => {
    const user = userEvent.setup()
    renderWizard()

    await user.click(await screen.findByRole('button', { name: 'Voir le format attendu' }))

    expect(await screen.findByText('Format attendu (v1)')).toBeInTheDocument()
    expect(screen.getByText('Une ligne par échantillon.')).toBeInTheDocument()
    expect(screen.getByText(/timestamp;ch1/)).toBeInTheDocument()

    // Copie de l'exemple dans le presse-papiers.
    const writeText = vi.fn().mockResolvedValue(undefined)
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true })
    try {
      await user.click(screen.getByRole('button', { name: 'Copier l’exemple' }))
      expect(await screen.findByText('Exemple copié')).toBeInTheDocument()
      expect(writeText).toHaveBeenCalledWith(FORMAT.example)
    } finally {
      delete (navigator as unknown as { clipboard?: unknown }).clipboard
    }
  })
})

describe('ImportWizard — étape 2 « Correspondance » (F17)', () => {
  async function renderAtMappingStep() {
    const user = userEvent.setup()
    const rendered = renderWizard()
    await pickFile(rendered.container as HTMLElement, new File([CSV], 'session.csv'))
    await goToMapping(user)
    return { user }
  }

  it('un formulaire invalide bloque l’avancement (pas d’appel)', { timeout: 15000 }, async () => {
    let postCalls = 0
    server.use(
      http.post(`${O}/api/v1/imports/`, () => {
        postCalls += 1
        return HttpResponse.json({ id: JOB_ID, status: 'pending' }, { status: 202 })
      }),
    )
    const { user } = await renderAtMappingStep()

    // Canal vide (NaN) + sportif non choisi.
    await user.clear(screen.getByLabelText('Canal — ch1'))
    await user.click(screen.getByRole('button', { name: 'Continuer' }))

    expect(await screen.findByText('Canal requis.')).toBeInTheDocument()
    expect(screen.getByText('Sportif requis.')).toBeInTheDocument()
    // Toujours à l'étape 2 : pas de bouton d'envoi, pas d'appel POST.
    expect(screen.queryByRole('button', { name: 'Envoyer' })).toBeNull()
    expect(postCalls).toBe(0)
  })

  it('deux colonnes sur le même canal : erreur d’unicité', { timeout: 15000 }, async () => {
    const { user } = await renderAtMappingStep()

    // Fréquence renseignée avant l'envoi : zod v4 saute les vérifications
    // d'objet (superRefine) dès qu'un champ a échoué en `invalid_type`
    // (champ vide → NaN), ce qui masquerait sinon l'erreur d'unicité.
    await user.type(screen.getByLabelText("Fréquence d'échantillonnage (Hz)"), '100')
    await user.clear(screen.getByLabelText('Canal — ch2'))
    await user.type(screen.getByLabelText('Canal — ch2'), '1')
    await user.click(screen.getByRole('button', { name: 'Continuer' }))

    expect(
      await screen.findByText('Ce canal est déjà utilisé par une autre colonne.'),
    ).toBeInTheDocument()
    // L'erreur de champ classique s'affiche en même temps.
    expect(screen.getByText('Sportif requis.')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Envoyer' })).toBeNull()
  })

  it(
    'badge « placement non déclaré » quand aucun placement n’est choisi',
    { timeout: 15000 },
    async () => {
      await renderAtMappingStep()

      expect(screen.getByRole('list', { name: 'Étape 2 sur 3' })).toBeInTheDocument()
      expect(screen.getByText('placement non déclaré')).toBeInTheDocument()
      expect(
        screen.getByText(
          "Aucun placement n'est déclaré : la séance sera créée sans positionnement des capteurs.",
        ),
      ).toBeInTheDocument()
    },
  )
})

describe('ImportWizard — étape 3 « Envoi & suivi » (F17)', () => {
  /**
   * `postHandler` remplace le handler par défaut (MSW : le dernier enregistré
   * gagne) — indispensable pour compter ou inspecter les requêtes d'envoi.
   */
  async function renderAtSubmitStep(
    options: { postResponse?: Response; postHandler?: HttpHandler } = {},
  ) {
    const user = userEvent.setup()
    server.use(
      options.postHandler ??
        http.post(
          `${O}/api/v1/imports/`,
          () =>
            options.postResponse ??
            HttpResponse.json({ id: JOB_ID, status: 'pending' }, { status: 202 }),
        ),
    )
    const rendered = renderWizard()
    await pickFile(rendered.container as HTMLElement, new File([CSV], 'session.csv'))
    await goToMapping(user)
    await goToSubmit(user)
    return { user }
  }

  it(
    '400 `mapping_mismatch` : message lisible par code (jamais brut)',
    { timeout: 15000 },
    async () => {
      const { user } = await renderAtSubmitStep({
        postResponse: HttpResponse.json(
          { error: { code: 'mapping_mismatch', message: 'column ch1 missing' } },
          { status: 400 },
        ),
      })

      await user.click(screen.getByRole('button', { name: 'Envoyer' }))

      expect(
        await screen.findByText('La correspondance ne correspond pas à l’en-tête du fichier.'),
      ).toBeInTheDocument()
      // Le message brut du backend n'est jamais affiché.
      expect(screen.queryByText('column ch1 missing')).toBeNull()
    },
  )

  it(
    'suivi : pending → completed (sondage), stats, rapport d’erreurs et lien séance',
    { timeout: 15000 },
    async () => {
      let postCalls = 0
      let jobGets = 0
      await renderAtSubmitStep({
        postHandler: http.post(`${O}/api/v1/imports/`, async ({ request }) => {
          postCalls += 1
          // Le multipart part bien (file + channel_mapping en JSON string).
          const contentType = request.headers.get('Content-Type') ?? ''
          expect(contentType).toContain('multipart/form-data')
          return HttpResponse.json({ id: JOB_ID, status: 'pending' }, { status: 202 })
        }),
      })
      server.use(
        http.get(`${O}/api/v1/imports/${JOB_ID}/`, () => {
          jobGets += 1
          // `...JOB_BASE` d'abord : il ne doit pas écraser les champs du test.
          if (jobGets === 1) return HttpResponse.json({ ...JOB_BASE, status: 'pending' })
          return HttpResponse.json({
            ...JOB_BASE,
            status: 'completed',
            session_id: SESSION_ID,
            stats: { total_lines: 1200, valid_samples: 1180, line_errors: 20 },
            error_report_url: `/api/v1/imports/${JOB_ID}/errors/`,
          })
        }),
      )

      // Bascule en horloges factices pour piloter le sondage (3 s).
      vi.useFakeTimers()
      try {
        const SETTLE_MS = 100
        async function advance(ms: number) {
          await act(async () => {
            await vi.advanceTimersByTimeAsync(ms)
            await vi.advanceTimersByTimeAsync(SETTLE_MS)
          })
        }

        fireEvent.click(screen.getByRole('button', { name: 'Envoyer' }))

        // Envoi multipart accepté (202).
        for (let i = 0; i < 5 && postCalls === 0; i += 1) await advance(0)
        expect(postCalls).toBe(1)

        // Premier sondage du job (démarré au rendu suivant).
        // Pas de `findBy*` sous horloges factices : leur minuterie interne serait
        // elle aussi factice → attente infinie. Assertions synchro après l'avance.
        for (let i = 0; i < 5 && jobGets === 0; i += 1) await advance(0)
        expect(jobGets).toBeGreaterThanOrEqual(1)
        // La réponse peut demander plusieurs cycles pour se propager jusqu'au rendu.
        for (let i = 0; i < 10 && !document.body.textContent?.includes('En attente'); i += 1) {
          await advance(0)
        }
        expect(screen.getByText('En attente')).toBeInTheDocument()

        // Deuxième sondage : le job passe completed → le polling s'arrête de lui-même.
        for (let i = 0; i < 6 && jobGets < 2; i += 1) await advance(3000)
        expect(jobGets).toBe(2)

        for (let i = 0; i < 10 && !document.body.textContent?.includes('Terminé'); i += 1) {
          await advance(0)
        }
        expect(screen.getByText('Terminé')).toBeInTheDocument()
        // Compteurs du pipeline.
        expect(screen.getByText('Lignes totales')).toBeInTheDocument()
        expect(screen.getByText('1200')).toBeInTheDocument()
        expect(screen.getByText('Échantillons valides')).toBeInTheDocument()
        expect(screen.getByText('1180')).toBeInTheDocument()
        expect(screen.getByText('Erreurs par ligne')).toBeInTheDocument()
        expect(screen.getByText('20')).toBeInTheDocument()

        // Rapport d'erreurs téléchargeable (bouton authentifié) + lien séance.
        expect(
          screen.getByRole('button', { name: 'Télécharger le rapport d’erreurs' }),
        ).toBeInTheDocument()
        const sessionLink = screen.getByRole('link', { name: 'Voir la séance créée' })
        expect(sessionLink).toHaveAttribute('href', `/app/sessions/${SESSION_ID}`)

        // Polling arrêté : plus aucune requête.
        await advance(12_000)
        expect(jobGets).toBe(2)
      } finally {
        vi.useRealTimers()
      }
    },
  )

  it('job en échec : message lisible fourni par le backend', { timeout: 15000 }, async () => {
    server.use(
      http.get(`${O}/api/v1/imports/${JOB_ID}/`, () =>
        HttpResponse.json({ ...JOB_BASE, status: 'failed', message: 'Fichier corrompu.' }),
      ),
    )
    const { user } = await renderAtSubmitStep()

    await user.click(screen.getByRole('button', { name: 'Envoyer' }))

    expect(await screen.findByText('Le traitement a échoué')).toBeInTheDocument()
    expect(
      await screen.findByText('Fichier corrompu.', undefined, { timeout: 5000 }),
    ).toBeInTheDocument()
  })
})

/** Base commune des réponses de job (formes `ImportJob`). */
const JOB_BASE = {
  id: JOB_ID,
  session_id: null,
  stats: {},
  error_report_url: null,
  message: '',
  created_at: '2026-11-24T10:00:00Z',
  started_at: null,
  finished_at: null,
}
