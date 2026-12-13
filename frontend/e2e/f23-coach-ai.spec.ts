import AxeBuilder from '@axe-core/playwright'
import { expect, test, type Page } from '@playwright/test'
import { mkdirSync } from 'node:fs'
import { join } from 'node:path'

// F23 : Coach IA génératif contre le VRAI backend (données de démonstration).
//
// Écart assumé : cette spec ne déclenche AUCUN travail LLM (ask/debrief/plan/
// review ne sont pas soumis) — le pipeline complet (Celery → Qwen4 local →
// validateur) est vérifié manuellement contre le modèle réel (voir
// backend/docs/16-coach-ai.md, « Vérification manuelle ») et couvert en
// unitaire (MSW). La spec e2e garantit ici : la page (gares, fil, actions,
// avertissement), les dialogues (intake / débrief / revue) et les captures.
//
// Le consentement est auto-réparé : si le compte de démonstration n'a pas
// encore accepté la divulgation, la spec clique « J'accepte » (POST réel).
const OUT_DIR = join('.dev', 'screenshots')
const API = 'http://127.0.0.1:8000'

const VIEWPORTS = [
  { name: 'desktop', width: 1440, height: 900 },
  { name: 'mobile', width: 390, height: 844 },
] as const

// Compte de démonstration (make demo-data), e-mail vérifié.
const DEMO_USER = { email: 'athlete@demo.local', password: 'Demo-Sportif-2026' }

// Références du run, résolues dans le beforeAll (aucun id en dur).
const refs: { athleteId: string } = { athleteId: '' }

// Le login est throttlé : un refresh token par compte, mis en cache pour la durée
// du run de fichier (tests séquentiels) et récolté après chaque test (rotation +
// blacklist côté backend).
const refreshCache: Record<string, string | null> = {
  [DEMO_USER.email]: null,
}

async function getRefreshToken(account: { email: string; password: string }): Promise<string> {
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
    // 429 : le budget a été consommé par un run précédent, on attend et réessaie.
    if (response.status === 429 && Date.now() < deadline) {
      await new Promise((resolve) => setTimeout(resolve, 5_000))
      continue
    }
    throw new Error(`f23 : login ${account.email} HTTP ${response.status}`)
  }
}

/**
 * Session pré-établie : refresh token posé dans localStorage avant tout chargement.
 * Le script est CONDITIONNEL : le backend fait tourner le refresh à chaque
 * restauration, il ne faut donc jamais réécrire un jeton plus frais déjà présent.
 */
async function seedSession(
  page: Page,
  account: { email: string; password: string },
): Promise<void> {
  const refresh = await getRefreshToken(account)
  await page.addInitScript((token) => {
    if (window.localStorage.getItem('emg.auth.refresh') === null) {
      window.localStorage.setItem('emg.auth.refresh', token)
    }
  }, refresh)
}

/** En fin de test : récolte le dernier jeton tourné pour chaîner le test suivant. */
async function harvestRefresh(
  page: Page,
  account: { email: string; password: string },
): Promise<void> {
  const current = await page.evaluate(() => window.localStorage.getItem('emg.auth.refresh'))
  if (current) refreshCache[account.email] = current
}

/** Refresh → access du compte courant (met le cache à jour pour la suite).
 *
 *  Le jeton en cache peut avoir été tourné par la PAGE entre deux tests (le
 *  backend blackliste l'ancien à chaque rotation) : en cas de 401, un login
 *  frais est tenté une fois — le throttle est géré par la boucle d'attente de
 *  getRefreshToken.
 */
async function accessToken(account: { email: string; password: string }): Promise<string> {
  for (let attempt = 0; ; attempt += 1) {
    const refresh = await getRefreshToken(account)
    const response = await fetch(`${API}/api/v1/auth/refresh/`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ refresh }),
    })
    if (response.ok) {
      const { access, refresh: rotated } = (await response.json()) as {
        access: string
        refresh: string
      }
      refreshCache[account.email] = rotated
      return access
    }
    if (response.status === 401 && attempt === 0) {
      refreshCache[account.email] = null // tourné/blacklisté : login frais
      continue
    }
    throw new Error(`accessToken : refresh HTTP ${response.status}`)
  }
}

/** Appel API brut avec jeton d'accès (préconditions du run, pas le client généré). */
async function apiFetch(
  token: string,
  method: 'GET',
  path: string,
): Promise<{ status: number; body: Record<string, unknown> }> {
  const response = await fetch(`${API}${path}`, {
    method,
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
  })
  let parsed: Record<string, unknown> = {}
  try {
    parsed = (await response.json()) as Record<string, unknown>
  } catch {
    // Corps vide : rien à parser.
  }
  return { status: response.status, body: parsed }
}

/** Chargement commun : en-tête de page rendu (timeout allongé — premier chargement
 * sur un serveur Vite frais peut forcer une re-optimisation des dépendances). */
async function gotoCoachAi(page: Page): Promise<void> {
  await page.goto('/app/coach-ai')
  await expect(page.getByRole('heading', { level: 1, name: 'Coach IA' })).toBeVisible({
    timeout: 30_000,
  })
}

/** Consentement auto-réparé : si la divulgation s'ouvre (compte frais), accepter.
 *
 *  Le dialogue n'apparaît qu'après résolution du statut — courte attente, puis
 *  acceptation réelle (POST consent/) si présent.
 */
async function ensureConsent(page: Page): Promise<void> {
  const dialog = page.getByRole('dialog')
  await dialog.waitFor({ state: 'visible', timeout: 3_000 }).catch(() => {})
  if (await dialog.isVisible()) {
    await expect(dialog.getByText('Avant de commencer')).toBeVisible()
    await dialog.getByRole('button', { name: 'J’accepte' }).click()
    await expect(dialog).toBeHidden({ timeout: 30_000 })
  }
}

test.describe('F23 : Coach IA génératif (vrai backend)', () => {
  test.describe.configure({ mode: 'serial' })

  test.beforeAll(async () => {
    // accessToken() se recharge seul en cas de jeton tourné entre deux runs.
    const access = await accessToken(DEMO_USER)

    // Profil athlète du compte de démonstration (aucun id en dur).
    const athletes = await apiFetch(access, 'GET', '/api/v1/athletes/?page=1&page_size=5')
    expect(athletes.status).toBe(200)
    const athleteRows = (athletes.body.results ?? []) as Array<{ id: string; email: string | null }>
    const own = athleteRows.find((row) => row.email === DEMO_USER.email)
    if (!own) throw new Error('f23 : profil athlète du compte de démonstration introuvable')
    refs.athleteId = own.id

    // Précondition documentée : le service IA doit être configuré sur cette
    // instance (AI_COACH_* dans backend/.env). Sinon la page affiche la gare
    // « Coach IA indisponible » et toute la spec échouerait en bloc.
    const status = await apiFetch(access, 'GET', '/api/v1/coach-ai/status/')
    expect(status.status, 'Coach IA configuré (AI_COACH_*)').toBe(200)
    expect(status.body.configured, 'AI_COACH_* renseignés dans backend/.env').toBe(true)

    console.log(`[f23] athlète=${refs.athleteId}`)
  })

  // --- Parcours contre le vrai backend -------------------------------------------

  test('affichage : fil, actions rapides, compteur de demandes, avertissement', async ({
    page,
  }) => {
    await seedSession(page, DEMO_USER)
    await gotoCoachAi(page)
    await ensureConsent(page)

    // Compteur de demandes du jour (statut réel : cap utilisé/limite).
    await expect(page.getByText(/demandes aujourd’hui/)).toBeVisible({ timeout: 30_000 })

    // Zone de fil (conversation récente du compte de démo OU état vide).
    await expect(page.getByRole('log', { name: 'Fil de conversation' })).toBeVisible()

    // Actions rapides disponibles.
    await expect(page.getByRole('button', { name: 'Débrief de séance' })).toBeVisible()
    await expect(page.getByRole('button', { name: 'Générer un programme' })).toBeVisible()
    await expect(page.getByRole('button', { name: 'Réviser mon plan' })).toBeVisible()

    // Avertissement permanent : pas d'avis médical.
    await expect(page.getByText(/réponses indicatives/)).toBeVisible()

    // Saisie active (consentement donné).
    await expect(page.getByLabel('Votre message au Coach IA')).toBeEnabled()

    await expect(page.locator('[data-skeleton]')).toHaveCount(0)
    await harvestRefresh(page, DEMO_USER)
  })

  test('dialogue d’intake : objectifs bornés, puis annulation', async ({ page }) => {
    await seedSession(page, DEMO_USER)
    await gotoCoachAi(page)
    await ensureConsent(page)

    await page.getByRole('button', { name: 'Générer un programme' }).click()
    const dialog = page.getByRole('dialog')
    await expect(dialog).toBeVisible({ timeout: 30_000 })

    // Champs du questionnaire (bornes miroir du backend).
    await expect(dialog.getByText('Objectif')).toBeVisible()
    await expect(dialog.getByLabel('Objectif')).toBeVisible()
    await expect(dialog.getByText('Jours / semaine')).toBeVisible()
    await expect(dialog.getByText('Minutes / séance')).toBeVisible()
    await expect(dialog.getByLabel('Jours / semaine')).toHaveValue('3')
    await expect(dialog.getByLabel('Minutes / séance')).toHaveValue('60')

    // Annulation : rien n'est mis en file.
    await dialog.getByRole('button', { name: 'Annuler' }).click()
    await expect(dialog).toBeHidden()

    await harvestRefresh(page, DEMO_USER)
  })

  test('dialogue de débrief : séance récente ou dernière séance, puis annulation', async ({
    page,
  }) => {
    await seedSession(page, DEMO_USER)
    await gotoCoachAi(page)
    await ensureConsent(page)

    await page.getByRole('button', { name: 'Débrief de séance' }).click()
    const dialog = page.getByRole('dialog')
    await expect(dialog).toBeVisible({ timeout: 30_000 })

    await expect(dialog.getByText('Séance concernée')).toBeVisible()
    // Option par défaut toujours proposée (le backend tranche : dernière séance).
    await expect(dialog.getByRole('button', { name: 'Dernière séance (par défaut)' })).toBeVisible({
      timeout: 30_000,
    })

    await dialog.getByRole('button', { name: 'Annuler' }).click()
    await expect(dialog).toBeHidden()

    await harvestRefresh(page, DEMO_USER)
  })

  test('dialogue de revue : note optionnelle bornée, puis annulation', async ({ page }) => {
    await seedSession(page, DEMO_USER)
    await gotoCoachAi(page)
    await ensureConsent(page)

    await page.getByRole('button', { name: 'Réviser mon plan' }).click()
    const dialog = page.getByRole('dialog')
    await expect(dialog).toBeVisible({ timeout: 30_000 })

    await expect(dialog.getByText('Votre note')).toBeVisible()
    // Compteur de caractères borné par `max_message_len` du statut.
    await expect(dialog.getByText('/ 2000')).toBeVisible()

    await dialog.getByRole('button', { name: 'Annuler' }).click()
    await expect(dialog).toBeHidden()

    await harvestRefresh(page, DEMO_USER)
  })

  // --- Captures d'écran (desktop 1440 px / mobile 390 px, clair et sombre) ------

  type CaptureState = {
    id: string
    /** Page chargée avec ses données réelles. */
    ready: (page: Page) => Promise<void>
    /** Interaction après chargement (ouvrir un dialogue…), avec ses attes. */
    interact?: (page: Page) => Promise<void>
  }

  const CAPTURE_STATES: CaptureState[] = [
    {
      id: 'page',
      ready: (page) =>
        expect(page.getByText(/réponses indicatives/)).toBeVisible({ timeout: 30_000 }),
    },
    {
      id: 'intake-dialog',
      ready: (page) =>
        expect(page.getByText(/demandes aujourd’hui/)).toBeVisible({ timeout: 30_000 }),
      interact: async (page) => {
        await page.getByRole('button', { name: 'Générer un programme' }).click()
        await expect(page.getByRole('dialog').getByText('Objectif')).toBeVisible()
      },
    },
    {
      id: 'debrief-dialog',
      ready: (page) =>
        expect(page.getByText(/demandes aujourd’hui/)).toBeVisible({ timeout: 30_000 }),
      interact: async (page) => {
        await page.getByRole('button', { name: 'Débrief de séance' }).click()
        await expect(
          page.getByRole('dialog').getByRole('button', { name: 'Dernière séance (par défaut)' }),
        ).toBeVisible({ timeout: 30_000 })
      },
    },
    {
      id: 'review-dialog',
      ready: (page) =>
        expect(page.getByText(/demandes aujourd’hui/)).toBeVisible({ timeout: 30_000 }),
      interact: async (page) => {
        await page.getByRole('button', { name: 'Réviser mon plan' }).click()
        await expect(page.getByRole('dialog').getByText(/Donnez vos instructions/)).toBeVisible()
      },
    },
  ]

  async function capture(
    page: Page,
    viewport: (typeof VIEWPORTS)[number],
    colorScheme: 'light' | 'dark',
    state: CaptureState,
  ): Promise<void> {
    await page.addInitScript((theme) => window.localStorage.setItem('theme', theme), colorScheme)
    await page.setViewportSize({ width: viewport.width, height: viewport.height })
    await page.emulateMedia({ colorScheme, reducedMotion: 'reduce' })

    await seedSession(page, DEMO_USER)
    await gotoCoachAi(page)
    await ensureConsent(page)
    await state.ready(page)
    if (state.interact) await state.interact(page)
    await expect(page.locator('[data-skeleton]')).toHaveCount(0)
    await page.waitForTimeout(400)

    mkdirSync(OUT_DIR, { recursive: true })
    const file = join(OUT_DIR, `f23-coach-ai-${state.id}-${viewport.name}-${colorScheme}.png`)
    await page.screenshot({ path: file, fullPage: true })

    await harvestRefresh(page, DEMO_USER)
  }

  for (const state of CAPTURE_STATES) {
    for (const viewport of VIEWPORTS) {
      for (const colorScheme of ['light', 'dark'] as const) {
        test(`capture ${state.id} / ${viewport.name} / ${colorScheme}`, async ({ page }) => {
          test.setTimeout(120_000)
          await capture(page, viewport, colorScheme, state)
        })
      }
    }
  }

  // --- Accessibilité (axe) ---------------------------------------------------------

  async function axeViolations(page: Page) {
    const results = await new AxeBuilder({ page }).analyze()
    return results.violations
  }

  test('axe Coach IA (clair, données réelles)', async ({ page }) => {
    test.setTimeout(180_000)
    await page.addInitScript((theme) => window.localStorage.setItem('theme', theme), 'light')
    await page.setViewportSize({ width: 1440, height: 900 })
    await page.emulateMedia({ colorScheme: 'light', reducedMotion: 'reduce' })

    await seedSession(page, DEMO_USER)
    await gotoCoachAi(page)
    await ensureConsent(page)
    await expect(page.getByText(/réponses indicatives/)).toBeVisible({ timeout: 30_000 })
    await expect(page.locator('[data-skeleton]')).toHaveCount(0)
    const violations = await axeViolations(page)
    expect(
      violations.map((v) => `${v.id} (${v.nodes.length})`),
      'axe Coach IA (clair)',
    ).toEqual([])

    await harvestRefresh(page, DEMO_USER)
  })

  test('axe Coach IA (sombre, données réelles)', async ({ page }) => {
    test.setTimeout(180_000)
    await page.addInitScript((theme) => window.localStorage.setItem('theme', theme), 'dark')
    await page.setViewportSize({ width: 1440, height: 900 })
    await page.emulateMedia({ colorScheme: 'dark', reducedMotion: 'reduce' })

    await seedSession(page, DEMO_USER)
    await gotoCoachAi(page)
    await ensureConsent(page)
    await expect(page.getByText(/réponses indicatives/)).toBeVisible({ timeout: 30_000 })
    await expect(page.locator('[data-skeleton]')).toHaveCount(0)
    const violations = await axeViolations(page)
    expect(
      violations.map((v) => `${v.id} (${v.nodes.length})`),
      'axe Coach IA (sombre)',
    ).toEqual([])

    await harvestRefresh(page, DEMO_USER)
  })
})
