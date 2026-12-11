import { expect, test, type Page } from '@playwright/test'
import { mkdirSync } from 'node:fs'
import { join } from 'node:path'

// F08 « circuits » (openGym) : des exercices CONSÉCUTIFS enchaînés tour après
// tour (pause seulement entre les tours). Le plan de capture est créé par
// l'API dans `beforeAll` : 2 lignes en circuit (mode circuit, 3 tours,
// enchaînement, repos 90 s entre tours) + 2 lignes hors circuit (sélection
// pour le dialogue du constructeur). Captures obligatoires (AGENTS.md :
// desktop 1440 px / mobile 390 px, thème clair et sombre) — matrice complète
// détail + constructeur × 2 viewports × 2 thèmes = 8 captures pleine page
// (détail : badges sur chaque membre + cible PAR TOUR uniquement — séries /
// repos portés par le circuit ; constructeur : puces circuit, contrôles
// séries/repos masqués sur les lignes circuit, bouton « Créer un circuit » à
// côté de « Ajouter un exercice ») + 1 capture viewport du dialogue de
// configuration avec sa liste d'inclusion (desktop clair — un `fullPage`
// avec élément `fixed` artefacte la couture).
const OUT_DIR = join('.dev', 'screenshots')
const API = 'http://127.0.0.1:8000'

// Compte de démonstration (make demo-data), e-mail vérifié.
const ACCOUNT = { email: 'athlete@demo.local', password: 'Demo-Sportif-2026' }
const WORKOUT_NAME = 'F08 Circuit E2E'

// Exercices de démonstration (bibliothèque globale) : 2 en circuit, 2 hors
// circuit (le dialogue du constructeur liste les 4 : tout coché par défaut,
// la capture décoche une ligne hors circuit pour montrer l'exclusion).
const CIRCUIT_SEARCHES = ['Bicep Curl', 'Squat']
const PLAIN_SEARCHES = ['Pull-Up', 'Leg Press']

type SearchResults = {
  results: Array<{
    id: string
    name: string
    image_url: string | null
    animation_url: string | null
  }>
}

let refresh = ''
let accessToken = ''
let workoutId = ''
let plainNames: string[] = []
let anyAnimation = false

async function api<T>(path: string, init: RequestInit = {}): Promise<T> {
  const response = await fetch(`${API}${path}`, {
    ...init,
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${accessToken}`,
      ...init.headers,
    },
  })
  if (!response.ok) throw new Error(`API ${init.method ?? 'GET'} ${path} HTTP ${response.status}`)
  return (await response.json()) as T
}

/**
 * Premier exercice de la recherche ayant un média réel, sinon le premier
 * résultat — en excluant les exercices déjà utilisés (le backend refuse un
 * même exercice deux fois dans un plan).
 */
async function findExercise(
  search: string,
  usedIds: Set<string>,
): Promise<SearchResults['results'][number]> {
  const page = await api<SearchResults>(
    `/api/v1/exercises/?search=${encodeURIComponent(search)}&page_size=10`,
  )
  const candidates = page.results.filter((e) => !usedIds.has(e.id))
  const found =
    candidates.find((e) => e.animation_url !== null || e.image_url !== null) ?? candidates[0]
  if (found === undefined) throw new Error(`Aucun exercice distinct « ${search} » en démo`)
  return found
}

test.beforeAll(async () => {
  // Login (throttlé 10/min : un seul login pour tout le fichier).
  const login = await fetch(`${API}/api/v1/auth/login/`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(ACCOUNT),
  })
  if (!login.ok) throw new Error(`login HTTP ${login.status}`)
  const tokens = (await login.json()) as { access: string; refresh: string }
  refresh = tokens.refresh
  accessToken = tokens.access

  // Quatre exercices DISTINCTS (le backend refuse les doublons dans un plan).
  const usedIds = new Set<string>()
  const circuitExercises = []
  for (const search of CIRCUIT_SEARCHES) {
    const exercise = await findExercise(search, usedIds)
    usedIds.add(exercise.id)
    anyAnimation ||= exercise.animation_url !== null
    circuitExercises.push(exercise)
  }
  const plainExercises = []
  for (const search of PLAIN_SEARCHES) {
    const exercise = await findExercise(search, usedIds)
    usedIds.add(exercise.id)
    anyAnimation ||= exercise.animation_url !== null
    plainExercises.push(exercise)
  }
  plainNames = plainExercises.map((exercise) => exercise.name)

  // Idempotence : un run précédent échoué peut avoir laissé un plan homonyme.
  const existing = await api<{ results: Array<{ id: string; name: string }> }>(
    '/api/v1/workouts/?page_size=100',
  )
  for (const leftover of existing.results.filter((w) => w.name === WORKOUT_NAME)) {
    await api(`/api/v1/workouts/${leftover.id}/`, { method: 'DELETE' })
  }

  // Plan de capture : 2 lignes consécutives partagent le jeton et la même
  // configuration (règle backend : ≥ 2 lignes, config identique) ; les 2
  // dernières restent hors circuit (champs omis → `null`). Séries = 3 sur
  // les lignes circuit : donnée LEGACY tolérée — l'affichage masque séries /
  // repos sur les membres circuit (le constructeur force 1 série / repos 0).
  const created = await api<{ id: string }>('/api/v1/workouts/', {
    method: 'POST',
    body: JSON.stringify({ name: WORKOUT_NAME }),
  })
  workoutId = created.id
  const circuitConfig = {
    circuit: 'e2e-circ',
    circuit_mode: 'circuit',
    circuit_rounds: 3,
    circuit_gap: 0,
    circuit_rest: 90,
  }
  await api(`/api/v1/workouts/${workoutId}/exercises/`, {
    method: 'PUT',
    body: JSON.stringify({
      exercises: [
        {
          exercise: circuitExercises[0].id,
          target_sets: 3,
          target_reps: 10,
          ...circuitConfig,
        },
        {
          exercise: circuitExercises[1].id,
          target_sets: 3,
          target_reps: 12,
          ...circuitConfig,
        },
        {
          exercise: plainExercises[0].id,
          target_sets: 3,
          target_reps: 8,
          rest_seconds: 60,
        },
        {
          exercise: plainExercises[1].id,
          target_sets: 2,
          target_seconds: 45,
          target_weight: 0,
        },
      ],
    }),
  })
})

test.afterAll(async () => {
  if (workoutId !== '' && accessToken !== '') {
    const response = await fetch(`${API}/api/v1/workouts/${workoutId}/`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${accessToken}` },
    })
    // 404 acceptable : le plan a pu être supprimé pendant le développement.
    if (!response.ok && response.status !== 404) {
      throw new Error(`cleanup : DELETE workout HTTP ${response.status}`)
    }
  }
})

/** Ferme la modale de consentement si elle apparaît (convention F07/F08/F20). */
async function dismissConsentModal(page: Page): Promise<void> {
  const modal = page.getByRole('dialog').first()
  try {
    await expect(modal).toBeVisible({ timeout: 2_000 })
  } catch {
    return
  }
  await modal.getByRole('button', { name: 'Plus tard' }).click()
  await expect(modal).toBeHidden()
}

/**
 * Attend que le plan de capture apparaisse dans la liste. Timeout large : sous
 * charge 1 CPU, le refetch de la liste après un `reload()` peut dépasser les
 * 5 s par défaut (le squelette `aria-busy` est affiché pendant ce temps).
 */
async function expectInList(page: Page) {
  await expect(page.getByRole('button', { name: WORKOUT_NAME })).toBeVisible({
    timeout: 20_000,
  })
}

/** Ouvre le détail du plan de capture depuis la liste (ligne ou carte). */
async function openDetail(page: Page) {
  await expectInList(page)
  await page.getByRole('button', { name: WORKOUT_NAME }).click()
  await expect(page.getByRole('heading', { level: 1, name: WORKOUT_NAME })).toBeVisible()
}

/**
 * Attend que les vidéos de la page soient décodées ET compositées (même
 * garde que le spec détail : `readyState >= 2` + une marge de frames).
 */
async function waitForVideos(page: Page): Promise<void> {
  if (!anyAnimation) return
  const videos = page.locator('video')
  const count = await videos.count()
  for (let index = 0; index < count; index += 1) {
    await expect
      .poll(() => videos.nth(index).evaluate((el) => (el as HTMLVideoElement).readyState), {
        timeout: 15_000,
      })
      .toBeGreaterThanOrEqual(2)
  }
  await page.waitForTimeout(500)
}

/**
 * Le détail affiche le circuit sur CHAQUE membre (badge mode + résumé) et,
 * pour chaque membre, uniquement sa cible PAR TOUR : séries et repos sont
 * portés par le circuit (tours, repos entre tours) et masqués — y compris
 * sur les données legacy (le plan de capture porte séries = 3 sur les lignes
 * circuit, toléré : le constructeur force 1 série / repos 0 au saving).
 */
async function expectCircuitBadges(page: Page) {
  await expect(page.getByText('Circuit', { exact: true })).toHaveCount(2)
  await expect(
    page.getByText('3 tour(s) · enchaînement · 90 s entre tours', { exact: true }),
  ).toHaveCount(2)
  // Cible par tour (reps des 2 membres du circuit) — et plus « X séries ».
  await expect(page.getByText('10 reps', { exact: true })).toBeVisible()
  await expect(page.getByText('12 reps', { exact: true })).toBeVisible()
  await expect(page.getByText('3 séries × 10 reps', { exact: true })).toHaveCount(0)
}

test('circuits : badges sur le détail, puces + dialogue dans le constructeur (captures)', async ({
  page,
}) => {
  // Session : refresh token posé avant tout chargement (rotation gérée par
  // l'app au démarrage — un seul seeding pour tout le test).
  await page.addInitScript((token) => {
    if (window.localStorage.getItem('emg.auth.refresh') === null) {
      window.localStorage.setItem('emg.auth.refresh', token)
    }
  }, refresh)

  mkdirSync(OUT_DIR, { recursive: true })
  test.setTimeout(300_000)

  // Matrice complète (AGENTS.md) : détail + constructeur × desktop/mobile ×
  // clair/sombre = 8 captures.
  const shot = (name: string) =>
    page.screenshot({ path: join(OUT_DIR, `f08-workout-circuit-${name}.png`), fullPage: true })

  /** Ouvre le constructeur depuis le détail : les 2 membres portent la puce. */
  const openBuilder = async () => {
    await page.getByRole('button', { name: 'Modifier' }).click()
    await expect(page.getByText('Constructeur d’entraînement')).toBeVisible()
    await expect(page.getByText('Circuit', { exact: true })).toHaveCount(2)
  }

  /** Bascule thème + viewport, recharge (→ liste) et rouvre le détail. */
  const showDetail = async (
    theme: 'light' | 'dark',
    viewport: { width: number; height: number },
  ) => {
    await page.evaluate((value) => window.localStorage.setItem('theme', value), theme)
    await page.setViewportSize(viewport)
    await page.emulateMedia({ colorScheme: theme, reducedMotion: 'reduce' })
    await page.reload()
    await dismissConsentModal(page)
    await openDetail(page)
    await expectCircuitBadges(page)
    await waitForVideos(page)
  }

  // Desktop clair : détail (badges sur les 2 membres) puis constructeur
  // (puces circuit, sélection de 2 lignes hors circuit, dialogue ouvert).
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.emulateMedia({ colorScheme: 'light', reducedMotion: 'reduce' })
  await page.goto('/app/workouts')
  await dismissConsentModal(page)
  await openDetail(page)
  await expectCircuitBadges(page)
  await waitForVideos(page)
  await shot('detail-desktop-light')

  await openBuilder()
  await expect(
    page.getByText('3 tour(s) · enchaînement · 90 s entre tours', { exact: true }),
  ).toHaveCount(2)
  // Constructeur SANS dialogue en pleine page : puces circuit sur les membres
  // + bouton « Créer un circuit » à côté de « Ajouter un exercice » (plus de
  // cases à cocher dans la liste : l'inclusion se règle dans le dialogue).
  // Retour en haut avant la capture : un `fullPage` avec chrome `fixed`
  // renderait celui-ci en pleine page.
  await page.evaluate(() => window.scrollTo(0, 0))
  await page.waitForTimeout(800)
  await shot('builder-desktop-light')

  // Entrée unique du geste : le bouton ouvre le dialogue avec la liste des
  // exercices du plan TOUTE cochée par défaut (décocher exclut) + la bulle
  // d'information qui explique le défaut.
  await page.getByRole('button', { name: 'Créer un circuit' }).click()
  const dialog = page.getByRole('dialog')
  await expect(dialog).toBeVisible()
  await expect(dialog.getByRole('heading', { name: 'Créer un circuit' })).toBeVisible()
  await expect(
    dialog.getByText(
      'Tous les exercices du plan sont cochés par défaut — décochez ceux à exclure du circuit.',
      { exact: true },
    ),
  ).toBeVisible()
  const memberBoxes = dialog.getByRole('checkbox')
  await expect(memberBoxes).toHaveCount(4)
  for (const box of await memberBoxes.all()) {
    await expect(box).toHaveAttribute('aria-checked', 'true')
  }
  // Décocher un exercice l'exclut du circuit (la dernière ligne du plan).
  await dialog
    .getByRole('checkbox', { name: `Sélectionner ${plainNames[1]} pour un circuit` })
    .uncheck()
  await expect(
    dialog.getByRole('checkbox', { name: `Sélectionner ${plainNames[1]} pour un circuit` }),
  ).toHaveAttribute('aria-checked', 'false')
  // `exact` : sans quoi « Tours » matcherait aussi « Repos entre tours (s) »
  // (Playwright cherche par sous-chaîne, contrairement à RTL).
  await expect(dialog.getByLabel('Tours', { exact: true })).toBeVisible()
  // Pas de « repos entre exercices » : un circuit s'enchaîne (gap forcé à 0
  // au saving) — la pause se règle entre les tours.
  await expect(dialog.getByLabel('Repos entre exercices (s)', { exact: true })).toHaveCount(0)
  await page.waitForTimeout(800)
  await page.screenshot({
    path: join(OUT_DIR, 'f08-workout-circuit-builder-desktop-light-dialog.png'),
    fullPage: false,
  })
  await dialog.getByRole('button', { name: 'Annuler' }).click()
  await expect(dialog).toBeHidden()

  // Desktop sombre : détail puis constructeur.
  await showDetail('dark', { width: 1440, height: 900 })
  await shot('detail-desktop-dark')
  await openBuilder()
  await page.waitForTimeout(800)
  await shot('builder-desktop-dark')

  // Mobile clair : détail empilé (3 boxes par exercice) puis constructeur.
  await showDetail('light', { width: 390, height: 844 })
  await shot('detail-mobile-light')
  await openBuilder()
  await page.waitForTimeout(800)
  await shot('builder-mobile-light')

  // Mobile sombre : détail puis constructeur (puces sur les lignes empilées).
  await showDetail('dark', { width: 390, height: 844 })
  await shot('detail-mobile-dark')
  await openBuilder()
  await page.waitForTimeout(800)
  await shot('builder-mobile-dark')
})
