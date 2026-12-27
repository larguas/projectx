import { expect, test, type Page } from '@playwright/test'
import { mkdirSync } from 'node:fs'
import { join } from 'node:path'

// Lecteur guidé d'une séance (F10) : parcours complet contre le VRAI backend —
// carte de démarrage → runner ÉTAPE par étape (gestes « Début / Fin » PAR
// SÉRIE ou PAR TOUR : « Début » lance l'étape et le premier segment, chaque
// série / tour a son « Début série N » / « Début du tour N » puis sa « Fin »
// qui valide le réel — dialogue, POST groupé — et déclenche le repos qui
// compte À PARTIR DE 0 ; « Fin de l'exercice » / « Fin du circuit » : fin
// anticipée, séries restantes validées à 0) → récapitulatif « déclaré vs fait ».
// Deux rythmes de validation : exercice isolé = série par série ; circuit =
// TOUR PAR TOUR (une validation par tour = toutes ses stations d'un coup,
// repos entre tours). Deux plans sont semés : un plan classique (exercice +
// temps maintenu) et un plan à CIRCUIT (deux exercices enchaînés = une seule
// étape, 1 série par tour). Six séances (créée, enregistrement ×4, terminée)
// sont créées par la spec et nettoyées au run suivant (marque `E2E Run`,
// suppression best-effort). Captures desktop 1440 px / mobile 390 px, thème
// clair et sombre, fichiers dans `.dev/screenshots/`.
const OUT_DIR = join('.dev', 'screenshots')
const API = 'http://127.0.0.1:8000'

const VIEWPORTS = [
  { name: 'desktop', width: 1440, height: 900 },
  { name: 'mobile', width: 390, height: 844 },
] as const

// Compte de démonstration (make demo-data), e-mail vérifié.
const DEMO_ATHLETE = { email: 'athlete@demo.local', password: 'Demo-Sportif-2026' }

// Marqueur unique par run : les lignes des runs précédents sont purgées en
// best-effort (les séances terminées peuvent porter des analyses détenues par
// le worker — un échec de suppression n'est jamais bloquant).
const RUN_MARK = `E2E Run ${new Date().toISOString().slice(0, 16).replace('T', ' ')}`

// Jeton de groupe du circuit semé (CharField ≤ 40 ; les lignes du circuit
// partagent ce jeton pour former UNE étape du lecteur).
const CIRCUIT_TOKEN = 'e2e-circuit'

type DemoAccount = { email: string; password: string }

// Le login est throttlé (10/min/IP) : un refresh token par compte, mis en cache
// pour la durée du run de fichier et récolté après chaque test (rotation +
// blacklist côté backend).
const refreshCache: Record<string, string | null> = {
  [DEMO_ATHLETE.email]: null,
}

async function getRefreshToken(account: DemoAccount): Promise<string> {
  const cached = refreshCache[account.email]
  if (cached) return cached
  const deadline = Date.now() + 120_000
  for (;;) {
    const response = await fetch(`${API}/api/v1/auth/login/`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(account),
    })
    if (response.ok) {
      const { refresh } = (await response.json()) as { refresh: string }
      refreshCache[account.email] = refresh
      return refresh
    }
    if (response.status === 429 && Date.now() < deadline) {
      await new Promise((resolve) => setTimeout(resolve, 5_000))
      continue
    }
    throw new Error(`seed : login ${account.email} HTTP ${response.status}`)
  }
}

/** Échange le refresh en cache contre un access (rotation : cache mis à jour). */
async function getAccess(account: DemoAccount): Promise<string> {
  const refresh = await getRefreshToken(account)
  const response = await fetch(`${API}/api/v1/auth/refresh/`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ refresh }),
  })
  if (!response.ok) throw new Error(`seed : refresh HTTP ${response.status}`)
  const { access, refresh: rotated } = (await response.json()) as {
    access: string
    refresh: string
  }
  refreshCache[account.email] = rotated
  return access
}

/** Appel API authentifié (node) : lève sur statut inattendu, `null` sur 204. */
async function api<T>(access: string, method: string, path: string, body?: unknown): Promise<T> {
  const response = await fetch(`${API}/api/v1${path}`, {
    method,
    headers: {
      Authorization: `Bearer ${access}`,
      ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
    },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  })
  if (!response.ok) {
    throw new Error(`seed : ${method} ${path} HTTP ${response.status} — ${await response.text()}`)
  }
  if (response.status === 204) return null as T
  return (await response.json()) as T
}

/**
 * Session pré-établie : refresh token posé dans localStorage avant tout
 * chargement. Le script est CONDITIONNEL : le backend fait tourner le refresh à
 * chaque restauration — ne jamais réécrire un jeton plus frais déjà présent.
 */
async function seedSession(page: Page, account: DemoAccount): Promise<void> {
  const refresh = await getRefreshToken(account)
  await page.addInitScript((token) => {
    if (window.localStorage.getItem('emg.auth.refresh') === null) {
      window.localStorage.setItem('emg.auth.refresh', token)
    }
  }, refresh)
}

/** En fin de test : récolte le dernier jeton tourné pour chaîner le test suivant. */
async function harvestRefresh(page: Page, account: DemoAccount): Promise<void> {
  const current = await page.evaluate(() => window.localStorage.getItem('emg.auth.refresh'))
  if (current) refreshCache[account.email] = current
}

/** Ferme la modale de consentement si elle apparaît (compte non consentant). */
async function dismissConsentIfPresent(page: Page): Promise<void> {
  await page
    .waitForResponse((response) => response.url().includes('/api/v1/privacy/consents'), {
      timeout: 15_000,
    })
    .catch(() => {})
  const modal = page.getByRole('dialog').first()
  try {
    await expect(modal).toBeVisible({ timeout: 1_500 })
  } catch {
    return
  }
  await modal.getByRole('button', { name: 'Plus tard' }).click()
  await expect(modal).toBeHidden()
}

/**
 * Le goto se résout sur « load » — avant React. On attend la coque puis la
 * disparition du repli Suspense (chunk de route transformé à la demande par
 * Vite : plusieurs secondes au premier paint).
 */
async function waitRouteLoaded(page: Page): Promise<void> {
  await expect(page.locator('main')).toBeVisible({ timeout: 20_000 })
  await expect(page.getByText('Chargement de l’application…').first()).toBeHidden({
    timeout: 20_000,
  })
}

interface SeededIds {
  startCard: string
  runner: string
  interactive: string
  circuitRun: string
  abandon: string
  summary: string
}
let seeded: SeededIds | null = null

/** Pages des runs paginées (best-effort : les erreurs ne bloquent jamais). */
async function listAll(access: string, path: string): Promise<Array<Record<string, unknown>>> {
  const rows: Array<Record<string, unknown>> = []
  let url: string | null = `${API}/api/v1${path}`
  while (url !== null) {
    const response = await fetch(url, { headers: { Authorization: `Bearer ${access}` } })
    if (!response.ok) return rows
    const body = (await response.json()) as {
      next: string | null
      results: Array<Record<string, unknown>>
    }
    rows.push(...body.results)
    url =
      body.next === null ? null : body.next.startsWith('http') ? body.next : `${API}${body.next}`
  }
  return rows
}

/** Purge best-effort des lignes « E2E Run » des runs précédents. */
async function cleanupPreviousRuns(): Promise<void> {
  let access: string
  try {
    access = await getAccess(DEMO_ATHLETE)
  } catch {
    return
  }
  const sessions = await listAll(access, '/sessions/?page_size=100')
  for (const row of sessions) {
    if (String(row.notes ?? '').startsWith('E2E Run')) {
      await fetch(`${API}/api/v1/sessions/${String(row.id)}/`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${access}` },
      }).catch(() => {})
    }
  }
  const workouts = await listAll(access, '/workouts/?page_size=100')
  for (const row of workouts) {
    if (String(row.name ?? '').startsWith('Plan E2E Run')) {
      await fetch(`${API}/api/v1/workouts/${String(row.id)}/`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${access}` },
      }).catch(() => {})
    }
  }
  const exercises = await listAll(access, '/exercises/?page_size=100')
  for (const row of exercises) {
    // La marque porte un horodatage (« Curl E2E Run 2026-… ») : `includes`,
    // pas `endsWith` (sinon aucune ligne n'est jamais purgée).
    if (String(row.name ?? '').includes('E2E Run')) {
      await fetch(`${API}/api/v1/exercises/${String(row.id)}/`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${access}` },
      }).catch(() => {})
    }
  }
}

/**
 * Sème deux plans et cinq séances :
 * - plan A : curl (2 × 10 reps @ 60 kg, repos 45 s) + tractions (1 × 30 s,
 *   poids du corps) — deux étapes distinctes ;
 * - plan B : squat + dips dans UN circuit openGym (même jeton, 3 tours,
 *   90 s de repos entre tours) — une seule étape.
 * Séances : créée (carte de démarrage), enregistrement ×4 (runner, parcours
 * interactif, circuit, fin anticipée), terminée avec journaux (récapitulatif
 * « déclaré vs fait » : au-dessus / atteint / non validée).
 */
async function seedGuidedSessions(): Promise<SeededIds> {
  const access = await getAccess(DEMO_ATHLETE)

  const athletes = await api<{ results: Array<{ id: string; email: string | null }> }>(
    access,
    'GET',
    '/athletes/?page_size=50',
  )
  const own = athletes.results.find((athlete) => athlete.email !== null)
  if (!own) throw new Error('seed : profil sportif propre introuvable')
  // Id figé hors closure : le rétrécissement de type ne survit pas dans
  // `makeSession` (fonction imbriquée).
  const athleteId = own.id

  const makeExercise = (name: string, movementType: string) =>
    api<{ id: string }>(access, 'POST', '/exercises/', {
      name: `${name} ${RUN_MARK}`,
      description: '',
      movement_type: movementType,
    })
  const exCurl = await makeExercise('Curl', 'isolation')
  const exTractions = await makeExercise('Tractions', 'compound')
  const exSquat = await makeExercise('Squat', 'compound')
  const exDips = await makeExercise('Dips', 'compound')

  const workoutA = await api<{ id: string }>(access, 'POST', '/workouts/', {
    name: `Plan ${RUN_MARK}`,
    athlete: own.id,
    notes: '',
  })
  await api(access, 'PUT', `/workouts/${workoutA.id}/exercises/`, {
    exercises: [
      {
        exercise: exCurl.id,
        target_sets: 2,
        target_reps: 10,
        target_weight: 60,
        rest_seconds: 45,
      },
      {
        exercise: exTractions.id,
        target_sets: 1,
        target_seconds: 30,
        target_weight: 0,
        rest_seconds: 60,
      },
    ],
  })

  // Plan circuit : deux lignes CONSÉCUTIVES au même jeton, configuration
  // identique (règles de groupe openGym `sgCircuit`) — une seule étape.
  // Convention du lecteur guidé : 1 série par tour — `target_sets` =
  // `circuit_rounds` (3 tours → 3 séries par station, 6 séries au total).
  const workoutB = await api<{ id: string }>(access, 'POST', '/workouts/', {
    name: `Plan ${RUN_MARK} — circuit`,
    athlete: own.id,
    notes: '',
  })
  const circuitRow = {
    circuit: CIRCUIT_TOKEN,
    circuit_mode: 'circuit',
    circuit_rounds: 3,
    circuit_rest: 90,
  }
  await api(access, 'PUT', `/workouts/${workoutB.id}/exercises/`, {
    exercises: [
      {
        exercise: exSquat.id,
        target_sets: 3,
        target_reps: 8,
        target_weight: 80,
        ...circuitRow,
      },
      {
        exercise: exDips.id,
        target_sets: 3,
        target_reps: 10,
        target_weight: 0,
        ...circuitRow,
      },
    ],
  })

  async function makeSession(workoutId: string, start: boolean): Promise<string> {
    const session = await api<{ id: string }>(access, 'POST', '/sessions/', {
      athlete: athleteId,
      session_type: 'training',
      workout: workoutId,
      source: 'pc',
      protocol_version: 1,
      notes: RUN_MARK,
    })
    // Démarrage SANS capteur : le lecteur guidé doit fonctionner en mode
    // sensorless (la commande relay est ignorée côté backend).
    if (start) await api(access, 'POST', `/sessions/${session.id}/start/`)
    return session.id
  }

  const startCard = await makeSession(workoutA.id, false)
  const runner = await makeSession(workoutA.id, true)
  const interactive = await makeSession(workoutA.id, true)
  const circuitRun = await makeSession(workoutB.id, true)
  // Séance dédiée au parcours « fin anticipée » (abandon : séries restantes à 0).
  const abandon = await makeSession(workoutA.id, true)

  // Séance terminée : deux séries validées (une AU-DESSUS de la cible, une À
  // la cible), une non validée — le récapitulatif montre les trois cas. Les
  // journaux portent aussi leurs mesures de TEMPS (chrono + repos réellement
  // pris) pour l'analyse du temps : la tractions a pris 50 s de repos pour 60 s
  // prescrits (écart −10 s → dans la tolérance ±15 s).
  const summary = await makeSession(workoutA.id, true)
  await api(access, 'POST', `/sessions/${summary}/set-logs/`, {
    line_order: 1,
    set_number: 1,
    actual_reps: 12,
    actual_weight: '62.5',
    duration_seconds: 75,
    notes: '',
  })
  await api(access, 'POST', `/sessions/${summary}/set-logs/`, {
    line_order: 2,
    set_number: 1,
    actual_seconds: 30,
    actual_weight: '0',
    duration_seconds: 35,
    rest_taken_seconds: 50,
    notes: '',
  })
  await api(access, 'POST', `/sessions/${summary}/complete/`)

  return { startCard, runner, interactive, circuitRun, abandon, summary }
}

test.beforeAll(async () => {
  await cleanupPreviousRuns()
  seeded = await seedGuidedSessions()
})

// --- Captures des écrans du lecteur guidé ---------------------------------------

const CAPTURE_PAGES = [
  { name: 'start-card', key: 'startCard' },
  { name: 'runner', key: 'runner' },
  { name: 'circuit-runner', key: 'circuitRun' },
  { name: 'summary', key: 'summary' },
] as const satisfies ReadonlyArray<{ name: string; key: keyof SeededIds }>

async function captureRun(
  page: Page,
  sessionId: string,
  name: string,
  viewport: (typeof VIEWPORTS)[number],
  colorScheme: 'light' | 'dark',
): Promise<void> {
  await page.addInitScript((theme) => window.localStorage.setItem('theme', theme), colorScheme)
  await page.setViewportSize({ width: viewport.width, height: viewport.height })
  await page.emulateMedia({ colorScheme, reducedMotion: 'reduce' })

  await seedSession(page, DEMO_ATHLETE)
  await page.goto(`/app/sessions/${sessionId}/run`)
  await dismissConsentIfPresent(page)
  await waitRouteLoaded(page)
  await expect(page.getByRole('heading', { level: 1 }).first()).toBeVisible()

  mkdirSync(OUT_DIR, { recursive: true })
  await page.screenshot({
    path: join(OUT_DIR, `session-run-${name}-${viewport.name}-${colorScheme}.png`),
    fullPage: true,
  })

  await harvestRefresh(page, DEMO_ATHLETE)
}

for (const viewport of VIEWPORTS) {
  for (const colorScheme of ['light', 'dark'] as const) {
    for (const capture of CAPTURE_PAGES) {
      test(`capture ${capture.name} / ${viewport.name} / ${colorScheme}`, async ({ page }) => {
        test.skip(seeded === null, 'seed avant tout')
        await captureRun(page, seeded![capture.key], capture.name, viewport, colorScheme)
      })
    }
  }
}

// --- Captures de l'onglet Analyse (variante « full ») : séance terminée avec
// journaux guidés MESURÉS (chrono + repos), sans run capteur → l'état vide
// honnête s'accompagne de l'analyse du temps (KPIs + 4 graphes). ---

for (const viewport of VIEWPORTS) {
  for (const colorScheme of ['light', 'dark'] as const) {
    test(`capture time-analytics / ${viewport.name} / ${colorScheme}`, async ({ page }) => {
      test.skip(seeded === null, 'seed avant tout')
      await page.addInitScript((theme) => window.localStorage.setItem('theme', theme), colorScheme)
      await page.setViewportSize({ width: viewport.width, height: viewport.height })
      await page.emulateMedia({ colorScheme, reducedMotion: 'reduce' })

      await seedSession(page, DEMO_ATHLETE)
      await page.goto(`/app/sessions/${seeded!.summary}?tab=analysis`)
      await dismissConsentIfPresent(page)
      await waitRouteLoaded(page)

      // L'état vide (aucun run capteur) + l'analyse du temps (journaux guidés).
      await expect(page.getByTestId('analytics-empty')).toBeVisible()
      await expect(page.getByTestId('session-time-section')).toBeVisible()
      await expect(page.getByTestId('session-time-chart-work-rest')).toBeVisible()
      await expect(page.getByTestId('session-time-chart-adherence')).toBeVisible()
      await expect(page.getByTestId('session-time-chart-reps')).toBeVisible()
      await expect(page.getByTestId('session-time-chart-seconds')).toBeVisible()
      await expect(page.getByTestId('session-time-chart-pace')).toBeVisible()

      mkdirSync(OUT_DIR, { recursive: true })
      await page.screenshot({
        path: join(OUT_DIR, `session-time-analytics-${viewport.name}-${colorScheme}.png`),
        fullPage: true,
      })

      await harvestRefresh(page, DEMO_ATHLETE)
    })
  }
}

// --- Parcours interactif : étape → validation (série par série hors circuit,
// tour par tour en circuit) → repos (comptage montant) → récapitulatif ---

test('parcours complet : démarrer l’étape, valider série par série, repos automatique, terminer', async ({
  page,
}) => {
  test.skip(seeded === null, 'seed avant tout')
  await seedSession(page, DEMO_ATHLETE)
  await page.goto(`/app/sessions/${seeded!.interactive}/run`)
  await dismissConsentIfPresent(page)
  await waitRouteLoaded(page)

  // Progression : 3 séries au total, étape 1 sur 2 (curl puis tractions).
  await expect(page.getByTestId('run-progress-sets')).toContainText('Série 1/3')
  await expect(page.getByText('Étape 1/2')).toBeVisible()

  // Étape 1 : badge « Prochain », séries pas encore affichées (non démarrée).
  const card1 = page.getByTestId('step-card-row-1')
  await expect(card1.getByText('Prochain')).toBeVisible()
  await expect(page.getByTestId('set-row-1-1')).toHaveCount(0)

  // Démarrage de l'étape (« Début ») : annonce, badge « En cours », séries +
  // cibles. Prescription UNIFORME (target_reps 10) : les deux séries affichent
  // la même cible résolue.
  await card1.getByRole('button', { name: 'Début' }).click()
  await expect(page.getByText(/C’est parti : Curl/)).toBeVisible()
  await expect(card1.getByText('En cours')).toBeVisible()
  await expect(page.getByTestId('set-row-1-1')).toBeVisible()
  await expect(page.getByTestId('set-row-1-1').getByText('10 reps · 60 kg')).toBeVisible()
  await expect(page.getByTestId('set-row-1-2').getByText('10 reps · 60 kg')).toBeVisible()

  // Mode NORMAL (exercice isolé, repos entre chaque série) : le « Début » de
  // l'étape a démarré le PREMIER segment — « Fin série 1 » valide la série
  // courante, puis la série 2 s'enchaîne avec son propre « Début ».
  await expect(card1.getByRole('button', { name: 'Fin série 1' })).toBeVisible()
  // Fin anticipée disponible dès que l'étape est en cours.
  await expect(card1.getByRole('button', { name: /Fin de l.exercice/ })).toBeVisible()

  // Série 1 : dialogue MONO-SÉRIE pré-rempli depuis la cible.
  await card1.getByRole('button', { name: 'Fin série 1' }).click()
  const dialog = page.getByRole('dialog')
  await expect(dialog.getByRole('heading', { name: /^Série 1/ })).toBeVisible()
  await expect(dialog.getByLabel(/Répétitions — Curl .*série 1/)).toHaveValue('10')
  // Le poids arrive du backend en chaîne décimale (contrat du schéma) : « 60.00 ».
  await expect(dialog.getByLabel(/Poids \(kg\) — Curl .*série 1/)).toHaveValue('60.00')
  await expect(dialog.getByLabel(/Répétitions — Curl .*série 2/)).toHaveCount(0)

  mkdirSync(OUT_DIR, { recursive: true })
  await page.screenshot({
    path: join(OUT_DIR, 'session-run-dialog-desktop-light.png'),
    fullPage: true,
  })

  // Réel saisi au-dessus de la cible sur la série 1 → validation de la série.
  await dialog.getByLabel(/Répétitions — Curl .*série 1/).fill('11')
  await dialog.getByRole('button', { name: 'Valider' }).click()

  // Toast au singulier, série 1 journalisée (pastille de durée = chrono mis
  // par la série), la série 2 devient la courante.
  await expect(page.getByText('1 série validée.')).toBeVisible()
  await expect(page.getByTestId('set-row-1-1')).toHaveAttribute('data-logged', 'true')
  await expect(page.getByTestId('set-row-1-1').getByTestId('set-duration')).toBeVisible()
  await expect(page.getByTestId('set-row-1-2')).toHaveAttribute('data-current', 'true')

  // Le repos de la série (45 s) démarre automatiquement : l'horloge compte
  // À PARTIR DE 0 (00:00 → 00:01…) avec la CIBLE affichée à côté ; à 45 s elle
  // continuera en affichant le dépassement (« +N s »).
  const timer = page.getByTestId('rest-timer')
  await expect(timer).toBeVisible()
  await expect(timer).toHaveAttribute('data-status', 'running')
  await expect(timer).toContainText(/00:0\d/)
  await expect(timer).toContainText('cible 00:45')

  // Ajustement ±15 s de la cible prescrite (l'écoulé n'est jamais modifié).
  await timer.getByRole('button', { name: 'Prolonger la cible de 15 secondes' }).click()
  await expect(timer).toContainText('cible 01:00')
  await timer.getByRole('button', { name: 'Réduire la cible de 15 secondes' }).click()
  await expect(timer).toContainText('cible 00:45')

  // Laisse la transition de couleur du bouton « Début » de l'étape suivante
  // (secondary → default) se stabiliser avant la capture.
  await page.waitForTimeout(300)
  await page.screenshot({
    path: join(OUT_DIR, 'session-run-rest-desktop-light.png'),
    fullPage: true,
  })

  // Série 2 : « Début série 2 » démarre SON chrono et ARRÊTE TOUT SEUL le
  // repos en cours (demande produit — pas besoin de « Fin du repos » avant de
  // déclarer le début de la série ; le temps réellement pris est journalisé).
  await card1.getByRole('button', { name: 'Début série 2' }).click()
  await expect(timer).toBeHidden()
  await card1.getByRole('button', { name: 'Fin série 2' }).click()
  const dialog2 = page.getByRole('dialog')
  await expect(dialog2.getByLabel(/Répétitions — Curl .*série 2/)).toHaveValue('10')
  await dialog2.getByRole('button', { name: 'Valider' }).click()
  await expect(page.getByTestId('set-row-1-2')).toHaveAttribute('data-logged', 'true')
  await expect(card1.getByText('Validé')).toBeVisible()

  // Le repos de la série 2 (45 s) repart de 0 — et « Fin du repos » reste
  // disponible pour arrêter avant la prescription (les deux chemins coexistent).
  await expect(page.getByTestId('rest-timer')).toContainText('cible 00:45')
  await page.getByTestId('rest-timer').getByRole('button', { name: 'Fin du repos' }).click()
  await expect(page.getByTestId('rest-timer')).toBeHidden()

  // Progression avancée : l'étape 2 (tractions) est la prochaine.
  await expect(page.getByTestId('run-progress-sets')).toContainText('Série 3/3')
  await expect(page.getByText('Étape 2/2')).toBeVisible()

  // Fin de séance : confirmation puis récapitulatif « déclaré vs fait ».
  await page.getByRole('button', { name: /Terminer la séance/ }).click()
  const endDialog = page.getByRole('dialog')
  await expect(endDialog.getByText('Terminer la séance ?')).toBeVisible()
  await endDialog.getByRole('button', { name: 'Terminer la séance' }).click()

  await expect(page.getByText('Déclaré vs fait')).toBeVisible()
  await expect(page.getByText(/Plan : Plan E2E Run/)).toBeVisible()
  // Série 1 : 11 reps > 10 (au-dessus) mais poids à la cible → conformité
  // GLOBALE « met » (la moins favorable prime) → pastille « Atteint ». Seule
  // la conformité globale est badgée ; les métriques detailles restent en texte.
  await expect(page.getByText('Fait : 11 reps · 60 kg').first()).toBeVisible()
  await expect(page.getByText('Atteint').first()).toBeVisible()
  // La série tractions n'a pas été validée pendant le parcours.
  await expect(page.getByText('Non validée').first()).toBeVisible()
  await expect(page.getByText('Totaux')).toBeVisible()

  // Analyse du temps (variante récapitulatif) : le parcours a mesuré deux
  // chronos (séries curl 1 et 2) et un repos réellement pris (série 2, arrêté
  // par « Début série 2 ») ; la série 1, sans repos préalable, porte un repos
  // « non mesuré ». KPIs + graphe travail/repos + réel vs cible (reps).
  await expect(page.getByTestId('session-time-section')).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Analyse du temps' })).toBeVisible()
  const kpis = page.getByTestId('session-time-kpis')
  await expect(kpis.getByText('Temps de travail')).toBeVisible()
  await expect(kpis.getByText('Repos tenus')).toBeVisible()
  await expect(page.getByTestId('session-time-chart-work-rest')).toBeVisible()
  await expect(page.getByTestId('session-time-chart-reps')).toBeVisible()
  // Variante « summary » : ni prescrit/pris ni rythme (réservés à l'onglet
  // Analyse, variante « full »).
  await expect(page.getByTestId('session-time-chart-adherence')).toHaveCount(0)
  await expect(page.getByTestId('session-time-chart-pace')).toHaveCount(0)

  await page.screenshot({
    path: join(OUT_DIR, 'session-run-summary-after-desktop-light.png'),
    fullPage: true,
  })

  await harvestRefresh(page, DEMO_ATHLETE)
})

test('circuit : validation TOUR PAR TOUR — 3 tours = 3 validations, repos entre tours', async ({
  page,
}) => {
  test.skip(seeded === null, 'seed avant tout')
  await seedSession(page, DEMO_ATHLETE)
  await page.goto(`/app/sessions/${seeded!.circuitRun}/run`)
  await dismissConsentIfPresent(page)
  await waitRouteLoaded(page)

  // Les deux lignes du circuit forment UNE étape (pas une carte par ligne).
  const card = page.getByTestId(`step-card-circuit-${CIRCUIT_TOKEN}`)
  await expect(card).toBeVisible()
  await expect(page.getByTestId('step-card-row-1')).toHaveCount(0)
  await expect(card.getByRole('heading', { name: 'Circuit' })).toBeVisible()
  await expect(card.getByText('2 exercices')).toBeVisible()
  await expect(card.getByText('Prochain')).toBeVisible()

  // 6 séries au total (3 tours × 2 stations — 1 série par tour), une seule
  // étape : la progression compte les séries matérialisées.
  await expect(page.getByTestId('run-progress-sets')).toContainText('Série 1/6')
  await expect(page.getByText('Étape 1/1')).toBeVisible()

  // « Début » : l'étape démarre, le tour 1 est proposé.
  await card.getByRole('button', { name: 'Début' }).click()
  await expect(card.getByText('En cours')).toBeVisible()
  await expect(card.getByText('Tour 1/3')).toBeVisible()

  // Fin du tour 1 : UN dialogue pour les DEUX stations du tour (une saisie
  // par station — la série 1 de chaque exercice).
  await card.getByRole('button', { name: 'Fin du tour 1' }).click()
  const dialog = page.getByRole('dialog')
  await expect(dialog.getByText('Fin du tour 1')).toBeVisible()
  await expect(dialog.getByText('2 exercices')).toBeVisible()
  await expect(dialog.getByLabel(/Répétitions — Squat .*série 1/)).toHaveValue('8')
  await expect(dialog.getByLabel(/Poids \(kg\) — Squat .*série 1/)).toHaveValue('80.00')
  await expect(dialog.getByLabel(/Répétitions — Dips .*série 1/)).toHaveValue('10')
  // Poids du corps : la cible vaut 0 kg.
  await expect(dialog.getByLabel(/Poids \(kg\) — Dips .*série 1/)).toHaveValue('0.00')

  // Un peu au-dessus de la cible sur la première station, puis validation du
  // tour (les deux stations d'un coup).
  await dialog.getByLabel(/Répétitions — Squat .*série 1/).fill('9')
  await dialog.getByRole('button', { name: 'Valider' }).click()

  // Un lot PAR TOUR : les 2 séries du tour 1 validées d'un coup, chacune avec
  // son chrono (pastille de durée sur les deux stations).
  await expect(page.getByText('2 séries validées.')).toBeVisible()
  await expect(card.getByTestId('set-duration')).toHaveCount(2)

  // Repos ENTRE TOURS du circuit (90 s prescrits), pas le repos des séries :
  // l'horloge compte À PARTIR DE 0 (cible affichée) et continuera au-delà
  // (« +N s »).
  const timer = page.getByTestId('rest-timer')
  await expect(timer).toBeVisible()
  await expect(timer).toHaveAttribute('data-status', 'running')
  await expect(timer).toContainText(/00:0\d/)
  await expect(timer).toContainText('cible 01:30')

  // Étape EN COURS : le badge de tour avance (2/3), les séries du tour 1
  // portent leur chrono — capture visuelle de cet état.
  await expect(card.getByText('Tour 2/3')).toBeVisible()
  mkdirSync(OUT_DIR, { recursive: true })
  await page.screenshot({
    path: join(OUT_DIR, 'session-run-circuit-round2-desktop-light.png'),
    fullPage: true,
  })

  // Tours 2 et 3 : même rythme — « Début du tour N » démarre le chrono du tour
  // ET ARRÊTE TOUT SEUL le repos entre tours (demande produit), puis « Fin du
  // tour N » ; l'indicateur de tour avance (2/3 puis 3/3).
  for (const round of [2, 3]) {
    await card.getByRole('button', { name: `Début du tour ${round}` }).click()
    await expect(page.getByTestId('rest-timer')).toBeHidden()
    await card.getByRole('button', { name: `Fin du tour ${round}` }).click()
    const dialogN = page.getByRole('dialog')
    await expect(dialogN.getByText(`Fin du tour ${round}`).first()).toBeVisible()
    await dialogN.getByRole('button', { name: 'Valider' }).click()
    await expect(dialogN).toBeHidden()
    if (round < 3) {
      await expect(card.getByText(`Tour ${round + 1}/3`)).toBeVisible()
    }
  }
  // Les 6 séries du circuit portent leur chrono.
  await expect(card.getByTestId('set-duration')).toHaveCount(6)

  // Tous les tours validés → étape terminée, plan complet.
  await expect(card.getByText('Validé')).toBeVisible()
  await expect(page.getByTestId('run-progress-sets')).toContainText('Série 6/6')
  await expect(page.getByTestId('run-all-done')).toBeVisible()

  mkdirSync(OUT_DIR, { recursive: true })
  await page.screenshot({
    path: join(OUT_DIR, 'session-run-circuit-done-desktop-light.png'),
    fullPage: true,
  })

  await harvestRefresh(page, DEMO_ATHLETE)
})

test("fin anticipée : « Fin de l'exercice » valide les séries restantes à 0 (modifiables)", async ({
  page,
}) => {
  test.skip(seeded === null, 'seed avant tout')
  await seedSession(page, DEMO_ATHLETE)
  await page.goto(`/app/sessions/${seeded!.abandon}/run`)
  await dismissConsentIfPresent(page)
  await waitRouteLoaded(page)

  const card1 = page.getByTestId('step-card-row-1')
  await card1.getByRole('button', { name: 'Début' }).click()

  // Série 1 réalisée et validée normalement (Début de l'étape = début série 1).
  await card1.getByRole('button', { name: 'Fin série 1' }).click()
  const dialog1 = page.getByRole('dialog')
  await dialog1.getByRole('button', { name: 'Valider' }).click()
  await expect(page.getByTestId('set-row-1-1')).toHaveAttribute('data-logged', 'true')

  // « Fin de l'exercice » : l'athlète abandonne — la série RESTANTE (2/2) est
  // proposée à 0, modifiable (une série réellement faite se saisit normalement).
  // Bouton d'arrêt bien visible : rouge franc (token `destructive`).
  await expect(card1.getByRole('button', { name: /Fin de l.exercice/ })).toHaveClass(
    /bg-destructive/,
  )
  await card1.getByRole('button', { name: /Fin de l.exercice/ }).click()
  const dialog = page.getByRole('dialog')
  await expect(dialog.getByText(/séries restantes sont proposées à 0/)).toBeVisible()
  await expect(dialog.getByLabel(/Répétitions — Curl .*série 1/)).toHaveCount(0)
  await expect(dialog.getByLabel(/Répétitions — Curl .*série 2/)).toHaveValue('0')

  mkdirSync(OUT_DIR, { recursive: true })
  await page.screenshot({
    path: join(OUT_DIR, 'session-run-abandon-dialog-desktop-light.png'),
    fullPage: true,
  })

  // 0 accepté par le backend (série abandonnée, sans chrono) : validation →
  // étape terminée.
  await dialog.getByRole('button', { name: 'Valider' }).click()
  await expect(page.getByTestId('set-row-1-2')).toHaveAttribute('data-logged', 'true')
  await expect(page.getByTestId('set-row-1-2').getByTestId('set-duration')).toHaveCount(0)
  await expect(card1.getByText('Validé')).toBeVisible()

  await harvestRefresh(page, DEMO_ATHLETE)
})
