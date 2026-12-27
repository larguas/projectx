import { delay, http, HttpResponse } from 'msw'
import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'

import type { components } from '@/api/schema'
import { Toaster } from '@/components/ui/sonner'
import { TEST_API_ORIGIN } from '@/test/api-origin'
import { renderWithProviders } from '@/test/render'
import { server } from '@/test/server'

vi.stubEnv('VITE_API_BASE_URL', TEST_API_ORIGIN)

// Imports dynamiques APRÈS le stub : le client d’API résout l’origine au chargement du module.
const { AnalyticsTab } = await import('./AnalyticsTab')
const {
  PINNED_RUN_ID,
  SUCCEEDED_RUN_ID,
  currentRunResponse,
  failedRunFixture,
  pendingRunFixture,
  runningRunFixture,
  runsListFixture,
  succeededRunFixture,
} = await import('./fixtures')
const { makeTimeSummary } = await import('@/features/sessions/time/fixtures')

type SessionDetail = components['schemas']['SessionDetail']

const O = TEST_API_ORIGIN
const SESSION_ID = 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee'
const ATHLETE_ID = '11111111-2222-4333-8444-555555555555'
const NEW_RUN_ID = 'f09a0009-9999-4999-8999-999999999999'

const CURRENT_URL = `${O}/api/v1/sessions/${SESSION_ID}/analytics/`
const RUNS_URL = `${O}/api/v1/sessions/${SESSION_ID}/analytics/runs/`
const SUMMARY_URL = `${O}/api/v1/sessions/${SESSION_ID}/workout-summary/`

const DEVICE_REF = {
  id: 'dev-1',
  name: 'Capteur démo',
  device_model: { id: 'model-1', manufacturer: 'Demo', name: 'EMG-X' },
}

/** Séance terminée, deux canaux EMG (n°1 et n°2 — alignés sur les fixtures). */
function makeSession(overrides: Partial<SessionDetail> = {}): SessionDetail {
  return {
    id: SESSION_ID,
    athlete: { id: ATHLETE_ID, sport: 'Rugby', display_name: null },
    session_type: 'training',
    setup: null,
    setup_declared: false,
    exercise: null,
    workout: null,
    status: 'completed',
    source: 'mobile',
    protocol_version: 1,
    started_at: '2026-11-20T08:00:00Z',
    ended_at: '2026-11-20T08:42:00Z',
    calibration_type: null,
    created_at: '2026-11-20T07:55:00Z',
    warnings: [],
    notes: '',
    acquisition_config: null,
    channels: [
      {
        id: 'ch-1',
        device: DEVICE_REF,
        channel_id: 1,
        muscle: { id: 'mus-1', name: 'Biceps brachial', muscle_group: 'mg-1' },
        side: 'left',
        data_type: 'emg_raw',
        units: 'µV',
        calibration: null,
      },
      {
        id: 'ch-2',
        device: DEVICE_REF,
        channel_id: 2,
        muscle: { id: 'mus-2', name: 'Deltoïde antérieur', muscle_group: 'mg-1' },
        side: 'right',
        data_type: 'emg_raw',
        units: 'µV',
        calibration: null,
      },
    ],
    devices: [],
    annotations: [],
    editable: false,
    ...overrides,
  }
}

/** Rendu de l'onglet + Toaster ; les handlers MSW sont fournis par le test. */
function renderTab(session: SessionDetail = makeSession()) {
  // Handler par défaut : « Analyse du temps » (récapitulatif de séance) —
  // monté dans les vues no_run et succeeded ; les tests le surchargent si besoin.
  server.use(http.get(SUMMARY_URL, () => HttpResponse.json(makeTimeSummary())))
  return renderWithProviders([
    {
      path: '*',
      element: (
        <>
          <AnalyticsTab sessionId={SESSION_ID} session={session} />
          <Toaster />
        </>
      ),
    },
  ])
}

describe('AnalyticsTab — chargement', () => {
  it('affiche des squelettes tant que le run courant n’est pas résolu', async () => {
    server.use(
      http.get(CURRENT_URL, async () => {
        await delay(150)
        return HttpResponse.json(succeededRunFixture(SESSION_ID))
      }),
      http.get(RUNS_URL, () => HttpResponse.json(runsListFixture(SESSION_ID))),
    )
    renderTab()

    const tab = await screen.findByTestId('analytics-tab')
    expect(tab).toHaveAttribute('aria-busy', 'true')
    expect(screen.queryByText('Algorithme v09.1.0')).not.toBeInTheDocument()

    // Résolution → vue complète.
    expect(await screen.findByText('Algorithme v09.1.0')).toBeInTheDocument()
  })
})

describe('AnalyticsTab — états sans données', () => {
  it('404 no_run : état vide honnête (aucune donnée inventée)', async () => {
    server.use(
      http.get(CURRENT_URL, () =>
        HttpResponse.json(
          { error: { code: 'no_run', message: 'Aucune analyse disponible pour cette séance.' } },
          { status: 404 },
        ),
      ),
      http.get(RUNS_URL, () => HttpResponse.json([])),
    )
    renderTab()

    const empty = await screen.findByTestId('analytics-empty')
    expect(within(empty).getByText('Aucune analyse pour cette séance')).toBeInTheDocument()
    expect(
      within(empty).getByText(
        "Cette séance n'a pas encore produit de résultats d'analyse (séance incomplète ou non traitée).",
      ),
    ).toBeInTheDocument()
    // L'analyse du temps (journaux guidés) s'affiche même sans run capteur.
    expect(screen.getByTestId('session-time-section')).toBeInTheDocument()
  })

  it('500 : état d’erreur + « Réessayer » qui recharge le run courant', async () => {
    const user = userEvent.setup()
    let calls = 0
    server.use(
      http.get(CURRENT_URL, () => {
        calls += 1
        if (calls === 1) {
          return HttpResponse.json(
            { error: { code: 'server_error', message: 'Erreur serveur.' } },
            { status: 500 },
          )
        }
        return HttpResponse.json(succeededRunFixture(SESSION_ID))
      }),
      http.get(RUNS_URL, () => HttpResponse.json(runsListFixture(SESSION_ID))),
    )
    renderTab()

    expect(await screen.findByRole('alert')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Réessayer' }))
    expect(await screen.findByText('Algorithme v09.1.0')).toBeInTheDocument()
  })
})

describe('AnalyticsTab — run en cours', () => {
  it('pending : message d’attente + barre de progression nommée', async () => {
    server.use(
      // GET /analytics/ renvoie SessionAnalytics : le run + caveats à la racine.
      http.get(CURRENT_URL, () =>
        HttpResponse.json(currentRunResponse(pendingRunFixture(SESSION_ID))),
      ),
      http.get(RUNS_URL, () => HttpResponse.json(runsListFixture(SESSION_ID))),
    )
    renderTab()

    const state = await screen.findByTestId('analytics-running')
    expect(within(state).getByText('Analyse en attente…')).toBeInTheDocument()
    expect(
      within(state).getByText(
        'La séance a été enregistrée : le traitement démarre dans un instant.',
      ),
    ).toBeInTheDocument()
    // Prop `label` du Progress (rôle progressbar) — requise par axe.
    expect(
      within(state).getByRole('progressbar', { name: 'Analyse en attente…' }),
    ).toBeInTheDocument()
  })

  it('running : message de traitement en cours', async () => {
    server.use(
      http.get(CURRENT_URL, () =>
        HttpResponse.json(currentRunResponse(runningRunFixture(SESSION_ID))),
      ),
      http.get(RUNS_URL, () => HttpResponse.json(runsListFixture(SESSION_ID))),
    )
    renderTab()

    const state = await screen.findByTestId('analytics-running')
    expect(within(state).getByText('Analyse en cours…')).toBeInTheDocument()
  })
})

describe('AnalyticsTab — run échoué', () => {
  it('affiche l’erreur du run et « Relancer le retraitement » ouvre le dialog', async () => {
    const user = userEvent.setup()
    server.use(
      http.get(CURRENT_URL, () =>
        HttpResponse.json(currentRunResponse(failedRunFixture(SESSION_ID))),
      ),
      http.get(RUNS_URL, () => HttpResponse.json(runsListFixture(SESSION_ID))),
    )
    renderTab()

    const state = await screen.findByTestId('analytics-failed')
    expect(within(state).getByText('Échec de l’analyse')).toBeInTheDocument()
    expect(
      within(state).getByText(
        'Échec du traitement : signal IMU tronqué (imu_accel, 4 200 échantillons sur 4 200 attendus).',
      ),
    ).toBeInTheDocument()

    await user.click(within(state).getByRole('button', { name: 'Relancer le retraitement' }))
    expect(await screen.findByTestId('analytics-reprocess-dialog')).toBeInTheDocument()
  })
})

describe('AnalyticsTab — vue complète (succeeded)', () => {
  it('affiche en-tête, réserves localisées, cartes par canal, tableau et qualité', async () => {
    server.use(
      http.get(CURRENT_URL, () => HttpResponse.json(succeededRunFixture(SESSION_ID))),
      http.get(RUNS_URL, () => HttpResponse.json(runsListFixture(SESSION_ID))),
    )
    renderTab()

    // En-tête : version d’algorithme, date de traitement, badge épinglé.
    expect(await screen.findByText('Algorithme v09.1.0')).toBeInTheDocument()
    expect(screen.getByText(/Traité le/)).toBeInTheDocument()
    expect(screen.getByText('Épinglée')).toBeInTheDocument()

    // Sélecteur d’historique monté (aria-label contractuel).
    expect(
      screen.getByRole('combobox', { name: 'Choisir une analyse parmi l’historique' }),
    ).toBeInTheDocument()

    // Réserves racine localisées (code `low_signal_quality` de la fixture).
    expect(
      screen.getByText('Qualité du signal dégradée sur une partie de la séance.'),
    ).toBeInTheDocument()

    // Cartes du canal 1 : libellé muscle + côté, valeur normalisée en % MVC.
    const channel1 = screen.getByRole('heading', { name: 'Biceps brachial — Gauche' })
      .parentElement as HTMLElement
    expect(within(channel1).getByText('34,5')).toBeInTheDocument() // RMS calibré
    expect(within(channel1).getAllByText('% MVC').length).toBe(4) // rms/mav/iemg/peak

    // Canal 2 non calibré : amplitude en µV, aucun badge % MVC.
    const channel2 = screen.getByRole('heading', { name: 'Deltoïde antérieur — Droit' })
      .parentElement as HTMLElement
    expect(within(channel2).getByText('412,8')).toBeInTheDocument()
    expect(within(channel2).queryAllByText('% MVC').length).toBe(0)

    // Niveau séance : répétitions (IMU, channel_id=null).
    expect(screen.getByText('12', { selector: '.text-3xl' })).toBeInTheDocument()

    // Tableau détaillé : lignes canal×métrique + ligne de niveau séance.
    const table = screen.getByTestId('analytics-metrics-table')
    // Le libellé du canal est répété sur chaque ligne du canal (une ligne par canal×métrique,
    // nécessaire à l’export CSV) : plusieurs occurrences attendues.
    expect(within(table).getAllByText('Biceps brachial — Gauche').length).toBeGreaterThan(0)
    // Le DataTable rend chaque ligne deux fois (tableau desktop + cartes mobile) : on cible
    // le <table> desktop pour compter les lignes réelles (une par canal×métrique).
    const grid = within(table).getByRole('table')
    expect(within(grid).getAllByText('RMS').length).toBe(2)

    // Qualité du signal : scores par flux + alerte backend telle quelle.
    const quality = screen.getByTestId('analytics-quality')
    expect(within(quality).getByText('Score 86/100')).toBeInTheDocument()
    expect(within(quality).getByText('Score 97/100')).toBeInTheDocument()
    expect(within(quality).getAllByText('Bonne qualité globale du signal.').length).toBe(3)
    expect(within(quality).getByText('missing_values')).toBeInTheDocument()
    expect(within(quality).getByText('3 lacunes > 20 ms dans le signal')).toBeInTheDocument()
    // Plage d’alerte convertie en secondes (indices / fréquence échantillonnage).
    expect(within(quality).getByText(/4,5 s – 4,7 s/)).toBeInTheDocument()
  })

  it('caveat inconnu : affiché tel quel via la clé « unknown », jamais masqué', async () => {
    server.use(
      http.get(CURRENT_URL, () =>
        HttpResponse.json(succeededRunFixture(SESSION_ID, { caveats: ['mystery_code'] })),
      ),
      http.get(RUNS_URL, () => HttpResponse.json(runsListFixture(SESSION_ID))),
    )
    renderTab()

    expect(
      await screen.findByText('Réserve signalée par le serveur (mystery_code).'),
    ).toBeInTheDocument()
  })

  it('sélectionne un run précédent dans l’historique (?run=<id>)', async () => {
    const user = userEvent.setup()
    let seenRun: string | null = null
    server.use(
      http.get(CURRENT_URL, ({ request }) => {
        seenRun = new URL(request.url).searchParams.get('run')
        return HttpResponse.json(
          succeededRunFixture(SESSION_ID, { id: PINNED_RUN_ID, caveats: [] }),
        )
      }),
      http.get(RUNS_URL, () => HttpResponse.json(runsListFixture(SESSION_ID))),
    )
    renderTab()

    // Le run courant est le run épinglé (le backend décide) : on sélectionne donc
    // l'AUTRE run réussi de l'historique — re-sélectionner le run courant serait
    // un no-op sans nouvelle requête (comportement attendu du sélecteur).
    await user.click(
      await screen.findByRole('combobox', { name: 'Choisir une analyse parmi l’historique' }),
    )
    await user.click(await screen.findByRole('option', { name: /f09a0002/ }))

    await waitFor(() => expect(seenRun).toBe(SUCCEEDED_RUN_ID))
  })

  it('la traçabilité s’ouvre dans le tiroir (version, calibration, paramètres)', async () => {
    const user = userEvent.setup()
    server.use(
      http.get(CURRENT_URL, () => HttpResponse.json(succeededRunFixture(SESSION_ID))),
      http.get(RUNS_URL, () => HttpResponse.json(runsListFixture(SESSION_ID))),
    )
    renderTab()

    await user.click(await screen.findByTestId('analytics-provenance-trigger'))
    const drawer = await screen.findByTestId('analytics-provenance-drawer')
    expect(within(drawer).getByText('Version de l’algorithme')).toBeInTheDocument()
    expect(within(drawer).getByText('09.1.0')).toBeInTheDocument()
    // Calibration : canaux disposant d’une référence MVC (numéro 1 dans la fixture).
    expect(within(drawer).getByText('Calibration')).toBeInTheDocument()
    expect(within(drawer).getByText('1', { selector: 'li' })).toBeInTheDocument()
  })

  it('séance non terminée : le déclencheur « Retraiter » est masqué', async () => {
    server.use(
      http.get(CURRENT_URL, () => HttpResponse.json(succeededRunFixture(SESSION_ID))),
      http.get(RUNS_URL, () => HttpResponse.json(runsListFixture(SESSION_ID))),
    )
    renderTab(makeSession({ status: 'recording' }))

    expect(await screen.findByText('Algorithme v09.1.0')).toBeInTheDocument()
    expect(screen.queryByTestId('analytics-reprocess-trigger')).not.toBeInTheDocument()
    // La traçabilité reste accessible.
    expect(screen.getByTestId('analytics-provenance-trigger')).toBeInTheDocument()
  })
})

describe('AnalyticsTab — retraitement', () => {
  it('lance un nouveau run (payload en secondes) et bascule dessus', async () => {
    const user = userEvent.setup()
    let postBody: unknown = null
    let newRunGets = 0
    server.use(
      http.get(CURRENT_URL, ({ request }) => {
        const run = new URL(request.url).searchParams.get('run')
        if (run === NEW_RUN_ID) {
          newRunGets += 1
          return HttpResponse.json(
            currentRunResponse(pendingRunFixture(SESSION_ID, { id: NEW_RUN_ID })),
          )
        }
        return HttpResponse.json(succeededRunFixture(SESSION_ID))
      }),
      http.get(RUNS_URL, () => HttpResponse.json(runsListFixture(SESSION_ID))),
      http.post(RUNS_URL, async ({ request }) => {
        postBody = await request.json()
        return HttpResponse.json(pendingRunFixture(SESSION_ID, { id: NEW_RUN_ID }), { status: 201 })
      }),
    )
    renderTab()

    // Déclencheur → dialog (fenêtre par défaut 500 ms) → valeur modifiée à 800 ms.
    await user.click(await screen.findByTestId('analytics-reprocess-trigger'))
    const dialog = await screen.findByTestId('analytics-reprocess-dialog')
    const input = within(dialog).getByLabelText('Fenêtre glissante MVC (ms)')
    // `input[type=number]` : jest-dom compare la valeur normalisée en nombre.
    expect(input).toHaveValue(500)
    await user.clear(input)
    await user.type(input, '800')

    await user.click(within(dialog).getByRole('button', { name: 'Lancer le retraitement' }))

    // Conversion ms → s faite par le hook : le payload est en secondes.
    await waitFor(() => expect(postBody).toEqual({ params: { calibration: { window_s: 0.8 } } }))
    expect(
      await screen.findByText('Retraitement lancé.', undefined, { timeout: 5000 }),
    ).toBeInTheDocument()
    // Le dialog se ferme et l’onglet suit le nouveau run (?run=<nouvelId>, état pending).
    await waitFor(() =>
      expect(screen.queryByTestId('analytics-reprocess-dialog')).not.toBeInTheDocument(),
    )
    expect(await screen.findByText('Analyse en attente…')).toBeInTheDocument()
    await waitFor(() => expect(newRunGets).toBeGreaterThan(0))
  })
})
