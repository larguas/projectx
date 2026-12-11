import { expect, test, type Page } from '@playwright/test'
import { mkdirSync } from 'node:fs'
import { join } from 'node:path'

// F08 détail en lecture seule : clic sur un entraînement de la liste →
// page pleine `WorkoutDetailPage` (prescription par série, replis openGym,
// « Max », poids du corps, repos défaut). Captures visuelles obligatoires
// (AGENTS.md : desktop 1440 px / mobile 390 px, thème clair et sombre) —
// liste modifiée (ligne/carte cliquable) + page détail.
//
// Le plan de capture est créé par l'API dans `beforeAll` (idempotent : les
// plans homonymes laissés par un run échoué sont supprimés d'abord).
const OUT_DIR = join('.dev', 'screenshots')
const API = 'http://127.0.0.1:8000'

// Compte de démonstration (make demo-data), e-mail vérifié.
const ACCOUNT = { email: 'athlete@demo.local', password: 'Demo-Sportif-2026' }
const WORKOUT_NAME = 'F08 Détail E2E'

// Exercices de démonstration AVEC média réel (animation ou photo) : les
// miniatures du détail sont vérifiables visuellement.
const PYRAMID_EXERCISE_SEARCH = 'Bicep Curl'
const PLAIN_EXERCISE_SEARCH = 'Squat'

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
let pyramidExerciseHasAnimation = false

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

/** Premier exercice de la recherche having un média réel, sinon le premier résultat. */
async function findExercise(search: string): Promise<SearchResults['results'][number]> {
  const page = await api<SearchResults>(
    `/api/v1/exercises/?search=${encodeURIComponent(search)}&page_size=10`,
  )
  const found =
    page.results.find((e) => e.animation_url !== null || e.image_url !== null) ?? page.results[0]
  if (found === undefined) throw new Error(`Aucun exercice « ${search} » en démo`)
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

  const pyramidExercise = await findExercise(PYRAMID_EXERCISE_SEARCH)
  const plainExercise = await findExercise(PLAIN_EXERCISE_SEARCH)
  pyramidExerciseHasAnimation = pyramidExercise.animation_url !== null

  // Idempotence : un run précédent échoué peut avoir laissé un plan homonyme.
  const existing = await api<{ results: Array<{ id: string; name: string }> }>(
    '/api/v1/workouts/?page_size=100',
  )
  for (const leftover of existing.results.filter((w) => w.name === WORKOUT_NAME)) {
    await api(`/api/v1/workouts/${leftover.id}/`, { method: 'DELETE' })
  }

  // Plan de capture : une ligne « pyramid sets » (reps dégressifs, poids et
  // repos dégressifs, dernière série à repli sur les valeurs uniformes) et une
  // ligne mode temps au poids du corps (repos non prescrit → défaut 90 s).
  const created = await api<{ id: string }>('/api/v1/workouts/', {
    method: 'POST',
    body: JSON.stringify({ name: WORKOUT_NAME }),
  })
  workoutId = created.id
  await api(`/api/v1/workouts/${workoutId}/exercises/`, {
    method: 'PUT',
    body: JSON.stringify({
      exercises: [
        {
          exercise: pyramidExercise.id,
          target_sets: 4,
          target_reps: 10,
          target_seconds: null,
          target_weight: 50,
          rest_seconds: 60,
          pyramid: [12, 10, 8, 6],
          pyramid_weight: [60, 55, 50, 0],
          pyramid_rest: [120, 90, 60, 0],
        },
        {
          exercise: plainExercise.id,
          target_sets: 3,
          target_reps: null,
          target_seconds: 30,
          target_weight: 0,
          rest_seconds: null,
          pyramid: null,
          pyramid_weight: null,
          pyramid_rest: null,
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
  // La liste est remplacée par la page détail (pleine page, pas de dialogue).
  await expect(page.getByRole('heading', { level: 1, name: WORKOUT_NAME })).toBeVisible()
}

/**
 * Attend que la vidéo de la page soit décodée ET compositée : `readyState >= 2`
 * seul peut photographier un cadre encore absent du compositeur (le fond
 * `bg-muted/40` du wrapper s'affiche alors à la place de l'image) — une
 * marge de quelques frames après le décodage le garantit.
 */
async function waitForDetailVideo(page: Page): Promise<void> {
  const video = page.locator('video').first()
  await expect
    .poll(() => video.evaluate((el) => (el as HTMLVideoElement).readyState), {
      timeout: 15_000,
    })
    .toBeGreaterThanOrEqual(2)
  await page.waitForTimeout(500)
}

test('détail en lecture seule : liste cliquable, prescription par série (captures)', async ({
  page,
}) => {
  test.setTimeout(180_000)

  // Session : refresh token posé avant tout chargement (rotation gérée par
  // l'app au démarrage — un seul seeding pour tout le test).
  await page.addInitScript((token) => {
    if (window.localStorage.getItem('emg.auth.refresh') === null) {
      window.localStorage.setItem('emg.auth.refresh', token)
    }
  }, refresh)

  // Desktop clair : la liste modifiée (ligne entière cliquable, nom en bouton)
  // puis le détail ouvert par un clic sur le nom.
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.emulateMedia({ colorScheme: 'light', reducedMotion: 'reduce' })
  await page.goto('/app/workouts')
  await dismissConsentModal(page)

  mkdirSync(OUT_DIR, { recursive: true })
  await expectInList(page)
  await page.screenshot({
    path: join(OUT_DIR, 'f08-workout-list-desktop-light.png'),
    fullPage: true,
  })

  await openDetail(page)
  // Prescription résumée : pyramide par série (repli de la série 4 sur le
  // poids uniforme) + ligne mode temps au poids du corps (repos défaut).
  await expect(page.getByText('Série 1 : 12 reps · 60 kg · repos 120 s')).toBeVisible()
  await expect(page.getByText('Série 4 : 6 reps · 50 kg · repos 60 s')).toBeVisible()
  await expect(
    page.getByText('3 séries × 30 s · poids du corps · repos 90 s (défaut)'),
  ).toBeVisible()
  // Lecture seule : aucun champ éditable sur la page.
  await expect(page.locator('input, select, textarea')).toHaveCount(0)
  if (pyramidExerciseHasAnimation) await waitForDetailVideo(page)
  await page.screenshot({
    path: join(OUT_DIR, 'f08-workout-detail-desktop-light.png'),
    fullPage: true,
  })

  // Desktop sombre.
  await page.evaluate(() => window.localStorage.setItem('theme', 'dark'))
  await page.emulateMedia({ colorScheme: 'dark', reducedMotion: 'reduce' })
  await page.reload()
  await dismissConsentModal(page)
  await openDetail(page)
  if (pyramidExerciseHasAnimation) await waitForDetailVideo(page)
  await page.screenshot({
    path: join(OUT_DIR, 'f08-workout-detail-desktop-dark.png'),
    fullPage: true,
  })

  // Mobile clair : carte entière cliquable → détail.
  await page.evaluate(() => window.localStorage.setItem('theme', 'light'))
  await page.setViewportSize({ width: 390, height: 844 })
  await page.emulateMedia({ colorScheme: 'light', reducedMotion: 'reduce' })
  await page.reload()
  await dismissConsentModal(page)
  await openDetail(page)
  if (pyramidExerciseHasAnimation) await waitForDetailVideo(page)
  await page.screenshot({
    path: join(OUT_DIR, 'f08-workout-detail-mobile-light.png'),
    fullPage: true,
  })

  // Mobile sombre : liste modifiée puis détail.
  await page.evaluate(() => window.localStorage.setItem('theme', 'dark'))
  await page.emulateMedia({ colorScheme: 'dark', reducedMotion: 'reduce' })
  await page.reload()
  await dismissConsentModal(page)
  await expectInList(page)
  await page.screenshot({
    path: join(OUT_DIR, 'f08-workout-list-mobile-dark.png'),
    fullPage: true,
  })
  await openDetail(page)
  if (pyramidExerciseHasAnimation) await waitForDetailVideo(page)
  await page.screenshot({
    path: join(OUT_DIR, 'f08-workout-detail-mobile-dark.png'),
    fullPage: true,
  })

  // Retour à la liste depuis la page détail.
  await page.getByRole('button', { name: 'Retour à la liste' }).click()
  await expectInList(page)
})
