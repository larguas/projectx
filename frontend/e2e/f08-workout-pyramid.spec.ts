import { expect, test, type Page } from '@playwright/test'
import { mkdirSync } from 'node:fs'
import { join } from 'node:path'

// F08 « pyramid sets » openGym : parcours réel du constructeur CONTRE le vrai
// backend avec les données de démonstration + captures visuelles obligatoires
// (AGENTS.md : desktop 1440 px / mobile 390 px, thème clair et sombre).
//
// Le plan de capture est créé par l'API dans `beforeAll` — ce qui valide au
// passage le round-trip des nouveaux champs `pyramid`, `pyramid_weight`,
// `pyramid_rest` (PUT /workouts/{id}/exercises/) et la lecture enrichie de la
// référence d'exercice (médias). Le test ouvre ensuite le constructeur et
// photographie la table par série + les miniatures (lignes du plan et picker).
const OUT_DIR = join('.dev', 'screenshots')
const API = 'http://127.0.0.1:8000'

// Compte de démonstration (make demo-data), e-mail vérifié.
const ACCOUNT = { email: 'athlete@demo.local', password: 'Demo-Sportif-2026' }
const WORKOUT_NAME = 'F08 Pyramide E2E'

const VIEWPORTS = [
  { name: 'desktop', width: 1440, height: 900 },
  { name: 'mobile', width: 390, height: 844 },
] as const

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
let exerciseId = ''
let exerciseName = ''
let exerciseHasAnimation = false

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

  // Exercice de démonstration AVEC média réel (animation ou photo) : les
  // miniatures du plan et du picker sont vérifiables visuellement.
  const search = await api<SearchResults>('/api/v1/exercises/?search=Bicep%20Curl&page_size=5')
  const withMedia = search.results.find((e) => e.animation_url !== null || e.image_url !== null)
  if (withMedia === undefined) throw new Error('Aucun « Bicep Curl » avec média en démo')
  exerciseId = withMedia.id
  exerciseName = withMedia.name
  exerciseHasAnimation = withMedia.animation_url !== null

  // Idempotence : un run précédent échoué peut avoir laissé un plan homonyme.
  const existing = await api<{ results: Array<{ id: string; name: string }> }>(
    '/api/v1/workouts/?page_size=100',
  )
  for (const leftover of existing.results.filter((w) => w.name === WORKOUT_NAME)) {
    await api(`/api/v1/workouts/${leftover.id}/`, { method: 'DELETE' })
  }

  // Plan + prescription PAR série (round-trip API des champs pyramide) :
  // reps dégressifs, poids prévu sur les 3 premières séries (la dernière vide
  // retombe sur le poids uniforme), repos dégressif également.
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
          exercise: exerciseId,
          target_sets: 4,
          target_reps: 10,
          target_seconds: null,
          target_weight: 50,
          rest_seconds: 60,
          pyramid: [12, 10, 8, 6],
          pyramid_weight: [60, 55, 50, 0],
          pyramid_rest: [120, 90, 60, 0],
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

/**
 * Carte du plan de capture dans la liste : table (`<tr>`) en desktop, cartes
 * (`<li>`) en mobile — la vue s'adapte au viewport. Le constructeur remplace
 * la liste : les deux ne coexistent jamais.
 */
function workoutCard(page: Page) {
  return page
    .getByRole('row')
    .filter({ hasText: WORKOUT_NAME })
    .or(page.getByRole('listitem').filter({ hasText: WORKOUT_NAME }))
}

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

test('constructeur : table « Pyramide » par série, miniatures et picker (captures)', async ({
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

  // La table par série reflétée depuis le backend + miniatures : vérifiées une
  // fois (desktop clair), puis photographiées dans les 4 combinaisons.
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto('/app/workouts')
  await dismissConsentModal(page)

  const card = workoutCard(page)
  await expect(card).toBeVisible()
  await card.getByRole('button', { name: 'Modifier' }).click()
  await expect(page.getByText('Constructeur d’entraînement')).toBeVisible()

  // Prescription par série reflétée (toggle actif + cellules).
  const pyramidSwitch = page.getByRole('switch', {
    name: `Prescrire les répétitions série par série — ${exerciseName}`,
  })
  await expect(pyramidSwitch).toBeChecked()
  await expect(page.getByLabel(`Répétitions de la série 1 — ${exerciseName}`)).toHaveValue('12')
  await expect(page.getByLabel(`Répétitions de la série 4 — ${exerciseName}`)).toHaveValue('6')
  await expect(page.getByLabel(`Poids (kg) de la série 1 — ${exerciseName}`)).toHaveValue('60')
  await expect(page.getByLabel(`Repos (s) de la série 3 — ${exerciseName}`)).toHaveValue('60')

  // Miniature de la ligne : média réel de l'exercice (animation ou photo).
  const lineItem = page
    .getByRole('list', { name: 'Exercices du plan' })
    .getByRole('listitem')
    .first()
  if (exerciseHasAnimation) {
    await expect(lineItem.locator('video')).toBeVisible()
  } else {
    await expect(lineItem.locator('img')).toBeVisible()
  }

  // Captures : 2 viewports × 2 thèmes (thème via localStorage + rechargement,
  // comme les captures F08 existantes).
  for (const viewport of VIEWPORTS) {
    for (const colorScheme of ['light', 'dark'] as const) {
      await page.evaluate((theme) => window.localStorage.setItem('theme', theme), colorScheme)
      await page.setViewportSize({ width: viewport.width, height: viewport.height })
      await page.emulateMedia({ colorScheme, reducedMotion: 'reduce' })
      await page.reload()
      await dismissConsentModal(page)

      const savedCard = workoutCard(page)
      await expect(savedCard).toBeVisible()
      await savedCard.getByRole('button', { name: 'Modifier' }).click()
      await expect(page.getByText('Constructeur d’entraînement')).toBeVisible()
      await expect(pyramidSwitch).toBeChecked()

      mkdirSync(OUT_DIR, { recursive: true })
      await page.screenshot({
        path: join(OUT_DIR, `f08-builder-pyramid-${viewport.name}-${colorScheme}.png`),
        fullPage: true,
      })
    }
  }

  // Picker : résultats avec vignettes (reps « curl » : la démo en contient
  // plusieurs, avec média). Desktop clair puis mobile sombre. Le thème suit le
  // localStorage (pas le seul colorScheme média) : on le repasse en clair.
  await page.evaluate(() => window.localStorage.setItem('theme', 'light'))
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.emulateMedia({ colorScheme: 'light', reducedMotion: 'reduce' })
  await page.reload()
  await dismissConsentModal(page)
  await workoutCard(page).getByRole('button', { name: 'Modifier' }).click()
  await expect(page.getByText('Constructeur d’entraînement')).toBeVisible()

  await page.getByRole('button', { name: 'Ajouter un exercice' }).click()
  const picker = page.getByRole('dialog')
  await picker.getByLabel('Rechercher un exercice').fill('curl')
  await expect(picker.getByRole('listitem').first()).toBeVisible({ timeout: 15_000 })
  await expect(picker.locator('video').first()).toBeVisible({ timeout: 15_000 })
  // Les vidéos sont en pause (`prefers-reduced-motion`) avec `preload=metadata` :
  // attendre la première image décodée avant de photographier (sinon des
  // cadres vides sur la capture).
  await expect
    .poll(
      () =>
        picker
          .locator('video')
          .first()
          .evaluate((el) => (el as HTMLVideoElement).readyState),
      {
        timeout: 15_000,
      },
    )
    .toBeGreaterThanOrEqual(2)
  await page.screenshot({
    path: join(OUT_DIR, 'f08-picker-thumbnails-desktop-light.png'),
    fullPage: true,
  })

  await page.evaluate(() => window.localStorage.setItem('theme', 'dark'))
  await page.setViewportSize({ width: 390, height: 844 })
  await page.emulateMedia({ colorScheme: 'dark', reducedMotion: 'reduce' })
  await page.reload()
  await dismissConsentModal(page)
  await expect(workoutCard(page)).toBeVisible()
  await workoutCard(page).getByRole('button', { name: 'Modifier' }).click()
  await expect(page.getByText('Constructeur d’entraînement')).toBeVisible()
  await page.getByRole('button', { name: 'Ajouter un exercice' }).click()
  const mobilePicker = page.getByRole('dialog')
  await mobilePicker.getByLabel('Rechercher un exercice').fill('curl')
  await expect(mobilePicker.getByRole('listitem').first()).toBeVisible({ timeout: 15_000 })
  await expect
    .poll(
      () =>
        mobilePicker
          .locator('video')
          .first()
          .evaluate((el) => (el as HTMLVideoElement).readyState),
      { timeout: 15_000 },
    )
    .toBeGreaterThanOrEqual(2)
  await page.screenshot({
    path: join(OUT_DIR, 'f08-picker-thumbnails-mobile-dark.png'),
    fullPage: true,
  })
})
