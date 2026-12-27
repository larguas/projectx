import { http, HttpResponse } from 'msw'
import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'

import { Toaster } from '@/components/ui/sonner'
import { TEST_API_ORIGIN } from '@/test/api-origin'
import { renderWithProviders } from '@/test/render'
import { server } from '@/test/server'

vi.stubEnv('VITE_API_BASE_URL', TEST_API_ORIGIN)

// Import dynamique APRÈS le stub : le client d'API résout l'origine au chargement du module.
const { SessionRunPanel } = await import('./SessionRunPanel')

const O = TEST_API_ORIGIN
const SESSION_ID = 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee'
const WORKOUT_ID = 'wk-11111111-2222-4333-8444-555555555555'
const EX_CURL = 'ex-curl-1111-4222-8333-444444444444'
const EX_TRACTIONS = 'ex-trac-1111-4222-8333-444444444444'

const DETAIL_URL = `${O}/api/v1/sessions/${SESSION_ID}/`
const PLAN_URL = `${O}/api/v1/sessions/${SESSION_ID}/workout-plan/`
const BULK_URL = `${O}/api/v1/sessions/${SESSION_ID}/set-logs/bulk/`
const SUMMARY_URL = `${O}/api/v1/sessions/${SESSION_ID}/workout-summary/`
const START_URL = `${O}/api/v1/sessions/${SESSION_ID}/start/`
const COMPLETE_URL = `${O}/api/v1/sessions/${SESSION_ID}/complete/`

/** Séance minimale : le lecteur ne lit que statut, exercice et plan. */
function makeSession(
  status: string,
  workout: Record<string, unknown> | null = { id: WORKOUT_ID, name: 'Haut du corps' },
) {
  return {
    id: SESSION_ID,
    athlete: { id: 'at-1', sport: 'Rugby' },
    session_type: 'training',
    setup: null,
    setup_declared: false,
    exercise: null,
    workout,
    status,
    source: 'pc',
    protocol_version: 1,
    started_at: status === 'created' ? null : '2026-12-25T08:00:00Z',
    ended_at: null,
    calibration_type: null,
    created_at: '2026-12-25T07:55:00Z',
    warnings: [] as string[],
    notes: '',
    acquisition_config: null,
    channels: [],
    devices: [],
    annotations: [],
    editable: true,
  }
}

/** Série déjà validée (journal du plan résolu). */
interface LoggedSet {
  order: number
  number: number
  reps?: number
  seconds?: number
  weight?: string
  duration?: number
  restTaken?: number
}

/** Journal de série tel que sérialisé dans le fixture plan (`PlanSetLog`). */
interface PlanLogFixture {
  id: string
  actual_reps: number | null
  actual_seconds: number | null
  actual_weight: string | null
  duration_seconds: number | null
  rest_taken_seconds: number | null
  notes: string
  logged_at: string
}

/**
 * Plan résolu. Hors circuit : curl (2 × 10/8 reps à 60 kg, repos 90 s) +
 * tractions (30 s, poids du corps) — deux étapes isolées. `circuitRest` > 0
 * place les deux lignes dans UN même circuit (jeton partagé) avec ce repos
 * entre tours : convention du lecteur guidé, 1 série par tour — `target_sets`
 * = nombre de tours (3), donc 3 séries par station (6 séries au total).
 */
function makePlan(logged: LoggedSet[] = [], circuitRest: number | null = null) {
  const isLogged = (order: number, number: number) =>
    logged.some((entry) => entry.order === order && entry.number === number)
  const logFor = (order: number, number: number, info?: LoggedSet): PlanLogFixture | null =>
    isLogged(order, number)
      ? {
          id: `log-${order}-${number}`,
          actual_reps: info?.seconds !== undefined ? null : (info?.reps ?? 10),
          actual_seconds: info?.seconds ?? null,
          actual_weight: info?.weight ?? (info?.seconds !== undefined ? '0.00' : '60.00'),
          duration_seconds: info?.duration ?? null,
          rest_taken_seconds: info?.restTaken ?? null,
          notes: '',
          logged_at: '2026-12-25T08:05:00Z',
        }
      : null
  const set = (
    setNumber: number,
    targets: { reps?: number; seconds?: number; weight?: string; rest: number },
    order: number,
  ) => ({
    set_number: setNumber,
    target_reps: targets.reps ?? null,
    target_seconds: targets.seconds ?? null,
    target_weight: targets.weight ?? null,
    rest_seconds: targets.rest,
    target_reps_max: false,
    log: logFor(
      order,
      setNumber,
      logged.find((entry) => entry.order === order && entry.number === setNumber),
    ),
  })
  const circuit =
    circuitRest === null
      ? null
      : {
          token: 'tok-1',
          mode: 'circuit',
          rounds: 3,
          gap: 0,
          rest: circuitRest,
          every: null,
          count: null,
          cap: null,
        }
  // Circuit : 1 série par tour (3 tours → 3 séries par station). Hors circuit :
  // curl 2 séries, tractions 1 série (rythme série par série).
  const curlSets = circuit
    ? [1, 2, 3].map((n) => set(n, { reps: 10, weight: '60.00', rest: 90 }, 1))
    : [
        set(1, { reps: 10, weight: '60.00', rest: 90 }, 1),
        set(2, { reps: 8, weight: '60.00', rest: 90 }, 1),
      ]
  const tractionSets = circuit
    ? [1, 2, 3].map((n) => set(n, { seconds: 30, weight: '0.00', rest: 120 }, 2))
    : [set(1, { seconds: 30, weight: '0.00', rest: 120 }, 2)]
  return {
    workout: { id: WORKOUT_ID, name: 'Haut du corps' },
    rows: [
      {
        order: 1,
        exercise: { id: EX_CURL, name: 'Curl biceps', image_url: null, animation_url: null },
        target_sets: curlSets.length,
        circuit,
        sets: curlSets,
      },
      {
        order: 2,
        exercise: { id: EX_TRACTIONS, name: 'Tractions', image_url: null, animation_url: null },
        target_sets: tractionSets.length,
        circuit,
        sets: tractionSets,
      },
    ],
  }
}

function makeSummary() {
  return {
    workout: { id: WORKOUT_ID, name: 'Haut du corps' },
    rows: [
      {
        order: 1,
        exercise: { id: EX_CURL, name: 'Curl biceps', image_url: null, animation_url: null },
        circuit: null,
        sets: [
          {
            set_number: 1,
            target: { reps: 10, seconds: null, weight: '60.00', rest_seconds: 90, reps_max: false },
            actual: { reps: 12, seconds: null, weight: '62.50' },
            compliance: { reps: 'above', seconds: null, weight: 'above', overall: 'above' },
            log_id: 'log-1',
          },
          {
            set_number: 2,
            target: { reps: 8, seconds: null, weight: '60.00', rest_seconds: 90, reps_max: false },
            actual: null,
            compliance: null,
            log_id: null,
          },
        ],
      },
    ],
    extra_logs: [],
    segments: [
      {
        kind: 'set',
        number: 1,
        line_order: 1,
        work_seconds: 75,
        rest_taken_seconds: 90,
        rest_prescribed_seconds: 90,
        rest_gap_seconds: 0,
        rest_on_target: true,
        reps_actual: 12,
        reps_target: 10,
        seconds_actual: null,
        seconds_target: null,
      },
    ],
    totals: {
      declared_sets: 2,
      logged_sets: 1,
      declared_reps: 18,
      actual_reps: 12,
      declared_seconds: 0,
      actual_seconds: 0,
      declared_volume_kg: '1080.00',
      actual_volume_kg: '750.00',
      work_seconds_total: 75,
      rest_seconds_total: 90,
      work_rest_ratio: 0.83,
      rest_measured_segments: 1,
      rest_on_target_segments: 1,
    },
  }
}

/** Entrée reçue par `POST set-logs/bulk/` (contrat `SessionSetLogBulkInputRequest`). */
interface PostedSetLog {
  line_order: number
  set_number: number
  actual_reps?: number | null
  actual_seconds?: number | null
  actual_weight?: string | null
  duration_seconds?: number | null
  rest_taken_seconds?: number | null
  notes?: string
}
interface PostedBulk {
  logs: PostedSetLog[]
  replace: boolean
}

/** Applique un lot posté au fixture plan (le refetch d'invalidation le voit). */
function applyBulkToPlan(plan: ReturnType<typeof makePlan>, posted: PostedBulk) {
  for (const entry of posted.logs) {
    const row = plan.rows.find((candidate) => candidate.order === entry.line_order)
    const target = row?.sets.find((candidate) => candidate.set_number === entry.set_number)
    if (target) {
      target.log = {
        id: `log-${entry.line_order}-${entry.set_number}`,
        actual_reps: entry.actual_reps ?? null,
        actual_seconds: entry.actual_seconds ?? null,
        actual_weight: entry.actual_weight ?? null,
        duration_seconds: entry.duration_seconds ?? null,
        rest_taken_seconds: entry.rest_taken_seconds ?? null,
        notes: entry.notes ?? '',
        logged_at: '2026-12-25T08:05:00Z',
      }
    }
  }
}

/** Rendu du lecteur + Toaster (messages d'erreur). */
function renderRun() {
  return renderWithProviders(
    [
      {
        path: '*',
        element: (
          <>
            <SessionRunPanel sessionId={SESSION_ID} />
            <Toaster />
          </>
        ),
      },
    ],
    { initialEntries: [`/app/sessions/${SESSION_ID}/run`] },
  )
}

describe('SessionRunPanel — carte de démarrage', () => {
  it('séance créée avec plan : carte « prêt à démarrer », démarrage → lecteur par étapes', async () => {
    const user = userEvent.setup()
    let status = 'created'
    server.use(
      http.get(DETAIL_URL, () => HttpResponse.json(makeSession(status))),
      http.get(PLAN_URL, () => HttpResponse.json(makePlan())),
      http.post(START_URL, () => {
        status = 'recording'
        return HttpResponse.json(makeSession('recording'))
      }),
    )
    renderRun()

    expect(await screen.findByText('Prêt à démarrer ?')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: /Démarrer la séance/ }))

    // Le lecteur suit le plan ÉTAPE par étape : progression + cartes d'étapes.
    expect(await screen.findByTestId('run-progress-sets')).toHaveTextContent('Série 1/3')
    expect(screen.getByText('Étape 1/2')).toBeInTheDocument()
    const card1 = screen.getByTestId('step-card-row-1')
    expect(within(card1).getByText('Curl biceps')).toBeInTheDocument()
    expect(within(card1).getByText('Prochain')).toBeInTheDocument()
    const card2 = screen.getByTestId('step-card-row-2')
    expect(within(card2).getByText('Tractions')).toBeInTheDocument()
    expect(within(card2).getByText('À venir')).toBeInTheDocument()
  })

  it('séance sans plan : état vide dédié', async () => {
    server.use(
      http.get(DETAIL_URL, () => HttpResponse.json(makeSession('created', null))),
      http.get(PLAN_URL, () => HttpResponse.json({ workout: null, rows: [] })),
    )
    renderRun()

    expect(await screen.findByText('Aucun plan d’entraînement')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Début/ })).not.toBeInTheDocument()
  })
})

describe('SessionRunPanel — déroulé par étapes', () => {
  it('exercice isolé : « Début » puis Début/Fin par série, repos automatique entre chaque série', async () => {
    const user = userEvent.setup()
    const plan = makePlan()
    // Collecte par tableau : l'assignation dans le closure MSW ne narre pas la
    // lecture en `never` (contrairement à `let posted`).
    const batches: PostedBulk[] = []
    server.use(
      http.get(DETAIL_URL, () => HttpResponse.json(makeSession('recording'))),
      http.get(PLAN_URL, () => HttpResponse.json(plan)),
      http.post(BULK_URL, async ({ request }) => {
        const posted = (await request.json()) as PostedBulk
        batches.push(posted)
        applyBulkToPlan(plan, posted)
        return HttpResponse.json({ logs: [] }, { status: 201 })
      }),
    )
    renderRun()

    const card1 = await screen.findByTestId('step-card-row-1')
    await user.click(within(card1).getByRole('button', { name: 'Début' }))

    // L'étape démarre : badge « En cours », séries + cibles résolues visibles.
    // Le « Début » de l'étape démarre le PREMIER segment : « Fin série 1 » est
    // proposé directement (série 1 = série courante, bordure accentuée).
    await waitFor(() => expect(within(card1).getByText('En cours')).toBeInTheDocument())
    expect(screen.getByTestId('set-row-1-1')).toHaveAttribute('data-logged', 'false')
    expect(screen.getByTestId('set-row-1-1')).toHaveAttribute('data-current', 'true')
    expect(screen.getByTestId('set-row-1-2')).toHaveAttribute('data-current', 'false')
    expect(screen.getByText('10 reps · 60 kg')).toBeInTheDocument()
    expect(screen.getByText('8 reps · 60 kg')).toBeInTheDocument()
    expect(within(card1).getByRole('button', { name: 'Fin série 1' })).toBeInTheDocument()
    // Fin anticipée disponible dès que l'étape est en cours.
    expect(within(card1).getByRole('button', { name: 'Fin de l’exercice' })).toBeInTheDocument()

    // Série 1 : dialogue MONO-SÉRIE pré-rempli depuis la cible.
    await user.click(within(card1).getByRole('button', { name: 'Fin série 1' }))
    const dialog = await screen.findByRole('dialog')
    expect(within(dialog).getByRole('heading', { name: /^Série 1/ })).toBeInTheDocument()
    const reps1 = within(dialog).getByLabelText('Répétitions — Curl biceps, série 1')
    expect(reps1).toHaveValue(10)
    expect(within(dialog).getByLabelText('Poids (kg) — Curl biceps, série 1')).toHaveValue(60)
    expect(
      within(dialog).queryByLabelText('Répétitions — Curl biceps, série 2'),
    ).not.toBeInTheDocument()

    // Réel saisi au-dessus de la cible sur la série 1.
    await user.clear(reps1)
    await user.type(reps1, '11')
    await user.click(within(dialog).getByRole('button', { name: 'Valider' }))

    // Un POST par série, sans remplacement. Le chrono « temps mis par la
    // série » voyage avec l'entrée (entre le « Début » et le « Fin »).
    await waitFor(() => expect(batches).toHaveLength(1))
    expect(batches[0].replace).toBe(false)
    expect(batches[0].logs).toHaveLength(1)
    expect(batches[0].logs[0]).toMatchObject({ line_order: 1, set_number: 1, actual_reps: 11 })
    expect(typeof batches[0].logs[0].duration_seconds).toBe('number')

    // Toast au singulier, série 1 journalisée (pastille de durée visible),
    // série 2 devient la série courante.
    expect(await screen.findByText('1 série validée.')).toBeInTheDocument()
    await waitFor(() =>
      expect(screen.getByTestId('set-row-1-1')).toHaveAttribute('data-logged', 'true'),
    )
    expect(
      within(screen.getByTestId('set-row-1-1')).getByTestId('set-duration'),
    ).toBeInTheDocument()
    await waitFor(() =>
      expect(screen.getByTestId('set-row-1-2')).toHaveAttribute('data-current', 'true'),
    )

    // Le repos de la série (90 s) démarre automatiquement : l'horloge compte
    // À PARTIR DE 0 (00:00 → 00:01…).
    const timer = screen.getByTestId('rest-timer')
    expect(timer).toHaveAttribute('data-status', 'running')
    expect(timer).toHaveTextContent(/00:0\d/)

    // Série 2 : « Début série 2 » (démarre SON chrono ET ARRÊTE TOUT SEUL le
    // repos en cours — demande produit, pas de « Fin du repos » préalable),
    // puis « Fin série 2 », pré-rempli depuis sa cible (8).
    await user.click(within(card1).getByRole('button', { name: 'Début série 2' }))
    expect(screen.queryByTestId('rest-timer')).not.toBeInTheDocument()
    await user.click(within(card1).getByRole('button', { name: 'Fin série 2' }))
    const dialog2 = await screen.findByRole('dialog')
    expect(within(dialog2).getByLabelText('Répétitions — Curl biceps, série 2')).toHaveValue(8)
    await user.click(within(dialog2).getByRole('button', { name: 'Valider' }))

    await waitFor(() => expect(batches).toHaveLength(2))
    // Chrono de la série 2 mesuré entre SON « Début » et sa « Fin ».
    expect(typeof batches[1].logs[0].duration_seconds).toBe('number')
    // Repos réellement pris avant la série 2 (capturé à l'arrêt du minuteur).
    expect(typeof batches[1].logs[0].rest_taken_seconds).toBe('number')
    // La série 1 (validée avant tout repos capturable) n'en porte pas.
    expect(batches[0].logs[0].rest_taken_seconds).toBeUndefined()
    // Étape terminée quand toutes les séries sont journalisées.
    await waitFor(() =>
      expect(within(screen.getByTestId('step-card-row-1')).getByText('Validé')).toBeInTheDocument(),
    )

    // La progression avance vers l'étape 2 (série 3 en cours).
    expect(screen.getByTestId('run-progress-sets')).toHaveTextContent('Série 3/3')
    expect(screen.getByText('Étape 2/2')).toBeInTheDocument()
  })

  it('repos : « Fin du repos » capture aussi le temps réellement pris avant la série suivante', async () => {
    const user = userEvent.setup()
    const plan = makePlan()
    const batches: PostedBulk[] = []
    server.use(
      http.get(DETAIL_URL, () => HttpResponse.json(makeSession('recording'))),
      http.get(PLAN_URL, () => HttpResponse.json(plan)),
      http.post(BULK_URL, async ({ request }) => {
        const posted = (await request.json()) as PostedBulk
        batches.push(posted)
        applyBulkToPlan(plan, posted)
        return HttpResponse.json({ logs: [] }, { status: 201 })
      }),
    )
    renderRun()

    const card1 = await screen.findByTestId('step-card-row-1')
    await user.click(within(card1).getByRole('button', { name: 'Début' }))
    // Série 1 validée : le repos (90 s) démarre.
    await user.click(within(card1).getByRole('button', { name: 'Fin série 1' }))
    const dialog1 = await screen.findByRole('dialog')
    await user.click(within(dialog1).getByRole('button', { name: 'Valider' }))
    await waitFor(() => expect(batches).toHaveLength(1))
    expect(screen.getByTestId('rest-timer')).toBeInTheDocument()

    // « Fin du repos » : l'athlète n'attend pas la prescription — le minuteur
    // s'arrête et le temps réellement pris est capturé pour la série suivante.
    await user.click(screen.getByRole('button', { name: 'Fin du repos' }))
    expect(screen.queryByTestId('rest-timer')).not.toBeInTheDocument()

    // Série 2 : « Début série 2 » (minuteur déjà arrêté — le temps capturé à
    // la « Fin du repos » est conservé) puis validation.
    await user.click(within(card1).getByRole('button', { name: 'Début série 2' }))
    await user.click(within(card1).getByRole('button', { name: 'Fin série 2' }))
    const dialog2 = await screen.findByRole('dialog')
    await user.click(within(dialog2).getByRole('button', { name: 'Valider' }))

    await waitFor(() => expect(batches).toHaveLength(2))
    expect(typeof batches[1].logs[0].rest_taken_seconds).toBe('number')
    expect(batches[1].logs[0].rest_taken_seconds).toBeGreaterThanOrEqual(0)
  })

  it('circuit : validation TOUR PAR TOUR — 3 tours = 3 validations, repos entre tours', async () => {
    const user = userEvent.setup()
    const plan = makePlan([], 120)
    const batches: PostedBulk[] = []
    server.use(
      http.get(DETAIL_URL, () => HttpResponse.json(makeSession('recording'))),
      http.get(PLAN_URL, () => HttpResponse.json(plan)),
      http.post(BULK_URL, async ({ request }) => {
        const posted = (await request.json()) as PostedBulk
        batches.push(posted)
        applyBulkToPlan(plan, posted)
        return HttpResponse.json({ logs: [] }, { status: 201 })
      }),
    )
    renderRun()

    // Les deux lignes du circuit forment UNE étape : 1 série par tour (3 tours
    // → 3 séries par station, 6 séries au total).
    const card = await screen.findByTestId('step-card-circuit-tok-1')
    expect(screen.queryByTestId('step-card-row-1')).not.toBeInTheDocument()
    expect(within(card).getByRole('heading', { name: 'Circuit' })).toBeInTheDocument()
    expect(screen.getByTestId('run-progress-sets')).toHaveTextContent('Série 1/6')

    await user.click(within(card).getByRole('button', { name: 'Début' }))
    await waitFor(() => expect(within(card).getByText('En cours')).toBeInTheDocument())

    // Indicateur de tour + bouton de fin du tour courant.
    expect(within(card).getByText('Tour 1/3')).toBeInTheDocument()

    // Tour 1 : dialogue avec UNE saisie par station (curl série 1, tractions
    // série 1) — les deux stations du tour validées d'un coup.
    await user.click(within(card).getByRole('button', { name: 'Fin du tour 1' }))
    const dialog = await screen.findByRole('dialog')
    expect(within(dialog).getByText('Fin du tour 1')).toBeInTheDocument()
    expect(within(dialog).getByLabelText('Répétitions — Curl biceps, série 1')).toHaveValue(10)
    expect(within(dialog).getByLabelText('Secondes tenues — Tractions, série 1')).toHaveValue(30)

    await user.click(within(dialog).getByRole('button', { name: 'Valider' }))

    // Un POST par tour : les séries du tour (une par station), ordre du plan.
    // Le chrono du tour (entre « Début »/validation précédente et « Fin du
    // tour N ») s'applique aux DEUX stations du tour.
    await waitFor(() => expect(batches).toHaveLength(1))
    expect(batches[0].replace).toBe(false)
    expect(batches[0].logs.map((entry) => [entry.line_order, entry.set_number])).toEqual([
      [1, 1],
      [2, 1],
    ])
    expect(batches[0].logs.every((entry) => typeof entry.duration_seconds === 'number')).toBe(true)

    // Repos ENTRE TOURS du circuit (120 s), pas le repos des séries :
    // l'horloge compte À PARTIR DE 0.
    expect(await screen.findByText('2 séries validées.')).toBeInTheDocument()
    const timer = screen.getByTestId('rest-timer')
    expect(timer).toHaveAttribute('data-status', 'running')
    expect(timer).toHaveTextContent(/00:0\d/)

    // Tours 2 et 3 : même rythme — « Début du tour N » (chrono du tour) puis
    // « Fin du tour N », le tour suivant s'enchaîne après validation.
    for (const round of [2, 3]) {
      await user.click(
        within(screen.getByTestId('step-card-circuit-tok-1')).getByRole('button', {
          name: `Début du tour ${round}`,
        }),
      )
      await user.click(
        within(screen.getByTestId('step-card-circuit-tok-1')).getByRole('button', {
          name: `Fin du tour ${round}`,
        }),
      )
      const dialogN = await screen.findByRole('dialog')
      await user.click(within(dialogN).getByRole('button', { name: 'Valider' }))
    }

    await waitFor(() => expect(batches).toHaveLength(3))
    expect(batches[1].logs.map((entry) => [entry.line_order, entry.set_number])).toEqual([
      [1, 2],
      [2, 2],
    ])
    expect(batches[2].logs.map((entry) => [entry.line_order, entry.set_number])).toEqual([
      [1, 3],
      [2, 3],
    ])
    // Repos ENTRE TOURS : arrêté tout seul au « Début du tour N » — le temps
    // réellement pris s'attache à toutes les stations du tour (comme le
    // snapshot `rest_seconds`). Aucun repos avant le tour 1.
    expect(batches[0].logs.every((entry) => entry.rest_taken_seconds === undefined)).toBe(true)
    expect(batches[1].logs.every((entry) => typeof entry.rest_taken_seconds === 'number')).toBe(
      true,
    )
    expect(batches[2].logs.every((entry) => typeof entry.rest_taken_seconds === 'number')).toBe(
      true,
    )

    // Tous les tours validés → étape terminée (et plan complet : 2 lignes).
    await waitFor(() =>
      expect(
        within(screen.getByTestId('step-card-circuit-tok-1')).getByText('Validé'),
      ).toBeInTheDocument(),
    )
    expect(screen.getByTestId('run-all-done')).toBeInTheDocument()
  })

  it("fin anticipée d'un exercice : séries restantes validées à 0 (modifiables)", async () => {
    const user = userEvent.setup()
    const plan = makePlan()
    const batches: PostedBulk[] = []
    server.use(
      http.get(DETAIL_URL, () => HttpResponse.json(makeSession('recording'))),
      http.get(PLAN_URL, () => HttpResponse.json(plan)),
      http.post(BULK_URL, async ({ request }) => {
        const posted = (await request.json()) as PostedBulk
        batches.push(posted)
        applyBulkToPlan(plan, posted)
        return HttpResponse.json({ logs: [] }, { status: 201 })
      }),
    )
    renderRun()

    const card1 = await screen.findByTestId('step-card-row-1')
    await user.click(within(card1).getByRole('button', { name: 'Début' }))
    // Série 1 réalisée et validée normalement.
    await user.click(within(card1).getByRole('button', { name: 'Fin série 1' }))
    const dialog1 = await screen.findByRole('dialog')
    await user.click(within(dialog1).getByRole('button', { name: 'Valider' }))
    await waitFor(() => expect(batches).toHaveLength(1))

    // « Fin de l’exercice » : l'athlète abandonne — la série RESTANTE (2/2)
    // est proposée à 0, modifiable. Bouton rouge franc (token `destructive`) :
    // action d'arrêt bien visible (demande produit).
    const abandonButton = within(screen.getByTestId('step-card-row-1')).getByRole('button', {
      name: 'Fin de l’exercice',
    })
    expect(abandonButton).toHaveClass('bg-destructive')
    await user.click(abandonButton)
    const dialog = await screen.findByRole('dialog')
    expect(within(dialog).getByText('Fin de l’exercice')).toBeInTheDocument()
    expect(within(dialog).getByText(/séries restantes sont proposées à 0/)).toBeInTheDocument()
    // Confirmation de la fin anticipée aussi en rouge : elle valide des
    // séries à 0 (non réalisées).
    expect(within(dialog).getByRole('button', { name: 'Valider' })).toHaveClass('bg-destructive')
    const reps2 = within(dialog).getByLabelText('Répétitions — Curl biceps, série 2')
    expect(reps2).toHaveValue(0)
    // La série déjà validée n'est pas re-saisie.
    expect(
      within(dialog).queryByLabelText('Répétitions — Curl biceps, série 1'),
    ).not.toBeInTheDocument()

    // 0 accepté (série abandonnée) : pas de chrono, pas de remplacement.
    await user.click(within(dialog).getByRole('button', { name: 'Valider' }))
    await waitFor(() => expect(batches).toHaveLength(2))
    expect(batches[1].replace).toBe(false)
    expect(batches[1].logs).toHaveLength(1)
    expect(batches[1].logs[0]).toMatchObject({ line_order: 1, set_number: 2, actual_reps: 0 })
    expect(batches[1].logs[0].duration_seconds).toBeUndefined()

    // L'étape est terminée : plus de bouton d'abandon.
    await waitFor(() =>
      expect(within(screen.getByTestId('step-card-row-1')).getByText('Validé')).toBeInTheDocument(),
    )
    expect(screen.queryByRole('button', { name: 'Fin de l’exercice' })).not.toBeInTheDocument()
  })

  it('fin anticipée d’un circuit : tours restants validés à 0, une entrée par station', async () => {
    const user = userEvent.setup()
    const plan = makePlan([], 120)
    const batches: PostedBulk[] = []
    server.use(
      http.get(DETAIL_URL, () => HttpResponse.json(makeSession('recording'))),
      http.get(PLAN_URL, () => HttpResponse.json(plan)),
      http.post(BULK_URL, async ({ request }) => {
        const posted = (await request.json()) as PostedBulk
        batches.push(posted)
        applyBulkToPlan(plan, posted)
        return HttpResponse.json({ logs: [] }, { status: 201 })
      }),
    )
    renderRun()

    const card = await screen.findByTestId('step-card-circuit-tok-1')
    await user.click(within(card).getByRole('button', { name: 'Début' }))
    // Tour 1 réalisé puis validé.
    await user.click(within(card).getByRole('button', { name: 'Fin du tour 1' }))
    const dialog1 = await screen.findByRole('dialog')
    await user.click(within(dialog1).getByRole('button', { name: 'Valider' }))
    await waitFor(() => expect(batches).toHaveLength(1))

    // « Fin du circuit » : les tours 2 et 3 (une entrée par station) sont
    // proposés à 0, modifiables. Bouton rouge franc (token `destructive`).
    const abandonButton = within(screen.getByTestId('step-card-circuit-tok-1')).getByRole(
      'button',
      { name: 'Fin du circuit' },
    )
    expect(abandonButton).toHaveClass('bg-destructive')
    await user.click(abandonButton)
    const dialog = await screen.findByRole('dialog')
    expect(within(dialog).getByText('Fin du circuit')).toBeInTheDocument()
    expect(within(dialog).getByText(/tours restants sont proposés à 0/)).toBeInTheDocument()
    expect(within(dialog).getByLabelText('Répétitions — Curl biceps, série 2')).toHaveValue(0)
    expect(within(dialog).getByLabelText('Secondes tenues — Tractions, série 3')).toHaveValue(0)

    await user.click(within(dialog).getByRole('button', { name: 'Valider' }))
    await waitFor(() => expect(batches).toHaveLength(2))
    expect(batches[1].replace).toBe(false)
    expect(batches[1].logs.map((entry) => [entry.line_order, entry.set_number])).toEqual([
      [1, 2],
      [1, 3],
      [2, 2],
      [2, 3],
    ])
    expect(
      batches[1].logs.every((entry) => entry.actual_reps === 0 || entry.actual_seconds === 0),
    ).toBe(true)
  })

  it('correction : étape déjà validée → pré-remplissage depuis les journaux, replace=true, chronos conservés', async () => {
    const user = userEvent.setup()
    const plan = makePlan([
      { order: 1, number: 1, reps: 12, weight: '62.50', duration: 65 },
      { order: 1, number: 2, reps: 9, weight: '60.00', duration: 40 },
    ])
    const batches: PostedBulk[] = []
    server.use(
      http.get(DETAIL_URL, () => HttpResponse.json(makeSession('recording'))),
      http.get(PLAN_URL, () => HttpResponse.json(plan)),
      http.post(BULK_URL, async ({ request }) => {
        batches.push((await request.json()) as PostedBulk)
        return HttpResponse.json({ logs: [] }, { status: 201 })
      }),
    )
    renderRun()

    const card1 = await screen.findByTestId('step-card-row-1')
    await waitFor(() => expect(within(card1).getByText('Validé')).toBeInTheDocument())
    await user.click(within(card1).getByRole('button', { name: 'Corriger' }))

    const dialog = await screen.findByRole('dialog')
    // Pré-remplissage depuis les journaux existants (pas les cibles du plan).
    expect(within(dialog).getByLabelText('Répétitions — Curl biceps, série 1')).toHaveValue(12)
    expect(within(dialog).getByLabelText('Poids (kg) — Curl biceps, série 1')).toHaveValue(62.5)

    await user.click(within(dialog).getByRole('button', { name: 'Valider' }))

    await waitFor(() => expect(batches).toHaveLength(1))
    expect(batches[0].replace).toBe(true)
    expect(batches[0].logs).toHaveLength(2)
    // La correction ne mesure pas : les chronos existants sont CONSERVÉS.
    expect(batches[0].logs.map((entry) => entry.duration_seconds)).toEqual([65, 40])
  })

  it('validation refusée (409 duplicate_set_log) : message dédié, dialogue ouvert', async () => {
    const user = userEvent.setup()
    server.use(
      http.get(DETAIL_URL, () => HttpResponse.json(makeSession('recording'))),
      http.get(PLAN_URL, () => HttpResponse.json(makePlan())),
      http.post(BULK_URL, () =>
        HttpResponse.json(
          { error: { code: 'duplicate_set_log', message: 'already logged' } },
          { status: 409 },
        ),
      ),
    )
    renderRun()

    const card1 = await screen.findByTestId('step-card-row-1')
    await user.click(within(card1).getByRole('button', { name: 'Début' }))
    await user.click(within(card1).getByRole('button', { name: 'Fin série 1' }))
    const dialog = await screen.findByRole('dialog')
    await user.click(within(dialog).getByRole('button', { name: 'Valider' }))

    // Le code stable du backend est traduit, le message brut jamais montré.
    expect(await screen.findByText('Cette série est déjà validée.')).toBeInTheDocument()
    // Le dialogue reste ouvert : la saisie n'est pas perdue.
    expect(screen.getByRole('dialog')).toBeInTheDocument()
  })

  it('plan entièrement validé : bandeau de fin, plus d’action à mener', async () => {
    const plan = makePlan([
      { order: 1, number: 1 },
      { order: 1, number: 2 },
      { order: 2, number: 1, seconds: 30, weight: '0.00' },
    ])
    server.use(
      http.get(DETAIL_URL, () => HttpResponse.json(makeSession('recording'))),
      http.get(PLAN_URL, () => HttpResponse.json(plan)),
    )
    renderRun()

    expect(await screen.findByTestId('run-all-done')).toBeInTheDocument()
    expect(screen.getByTestId('run-progress-sets')).toHaveTextContent('Série 3/3')
    expect(screen.getByText('Toutes les séries du plan sont validées.')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Début' })).not.toBeInTheDocument()
    expect(screen.getAllByText('Validé')).toHaveLength(2)
  })

  it('termine la séance : confirmation puis récapitulatif', async () => {
    const user = userEvent.setup()
    let status = 'recording'
    server.use(
      http.get(DETAIL_URL, () => HttpResponse.json(makeSession(status))),
      http.get(PLAN_URL, () => HttpResponse.json(makePlan())),
      http.post(COMPLETE_URL, () => {
        status = 'completed'
        return HttpResponse.json(makeSession('completed'))
      }),
      http.get(SUMMARY_URL, () => HttpResponse.json(makeSummary())),
    )
    renderRun()

    await user.click(await screen.findByRole('button', { name: /Terminer la séance/ }))
    const dialog = await screen.findByRole('dialog')
    expect(within(dialog).getByText('Terminer la séance ?')).toBeInTheDocument()
    await user.click(within(dialog).getByRole('button', { name: 'Terminer la séance' }))

    // Récapitulatif « déclaré vs fait » : conformité et séries non validées.
    expect(await screen.findByText('Déclaré vs fait')).toBeInTheDocument()
    expect(screen.getByText('Plan : Haut du corps')).toBeInTheDocument()
    expect(screen.getAllByText('Au-dessus').length).toBeGreaterThan(0)
    expect(screen.getByText('Non validée')).toBeInTheDocument()
    expect(screen.getByText('Totaux')).toBeInTheDocument()
    // Analyse du temps : la section apparaît (segments journalisés par le lecteur).
    expect(screen.getByTestId('session-time-section')).toBeInTheDocument()
    expect(screen.getByText('Analyse du temps')).toBeInTheDocument()
  })
})

describe('SessionRunPanel — états finaux', () => {
  it('séance annulée : message dédié', async () => {
    server.use(
      http.get(DETAIL_URL, () => HttpResponse.json(makeSession('cancelled'))),
      http.get(PLAN_URL, () => HttpResponse.json(makePlan())),
    )
    renderRun()

    expect(await screen.findByText('Cette séance a été annulée.')).toBeInTheDocument()
  })

  it('récapitulatif sans aucune série validée', async () => {
    server.use(
      http.get(DETAIL_URL, () => HttpResponse.json(makeSession('completed'))),
      http.get(PLAN_URL, () => HttpResponse.json(makePlan())),
      http.get(SUMMARY_URL, () =>
        HttpResponse.json({
          workout: { id: WORKOUT_ID, name: 'Haut du corps' },
          rows: [],
          extra_logs: [],
          segments: [],
          totals: {
            declared_sets: 0,
            logged_sets: 0,
            declared_reps: 0,
            actual_reps: 0,
            declared_seconds: 0,
            actual_seconds: 0,
            declared_volume_kg: '0.00',
            actual_volume_kg: '0.00',
            work_seconds_total: 0,
            rest_seconds_total: 0,
            work_rest_ratio: null,
            rest_measured_segments: 0,
            rest_on_target_segments: 0,
          },
        }),
      ),
    )
    renderRun()

    expect(
      await screen.findByText('Aucune série n’a été validée pendant cette séance.'),
    ).toBeInTheDocument()
  })
})
