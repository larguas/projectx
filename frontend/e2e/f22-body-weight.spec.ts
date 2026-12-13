import AxeBuilder from '@axe-core/playwright'
import { expect, test, type Page } from '@playwright/test'
import { mkdirSync } from 'node:fs'
import { join } from 'node:path'

// F22 : suivi du poids de corps contre le VRAI backend (données de démonstration).
//
// État de la démo documenté par cette spec (seed_demo.py, blocs « weight ») :
// - Awa (athlete@demo.local) : perte vers 71 kg, pesée hebdomadaire, dernière
//   pesée il y a 7 jours → le check-in est DÛ (bandeau d'invitation visible) ;
// - Lucas (athlete2@demo.local) : prise vers 86 kg, bimensuelle, dernière pesée
//   il y a 2 jours → à jour (contre-état ; non exercé ici — un seul compte par
//   run pour rester sous le throttle de login).
//
// Les tests écrivent des pesées réelles puis nettoient via l'API (avant et après) :
// la démo reste dans son état documenté après chaque run.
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
    throw new Error(`f22 : login ${account.email} HTTP ${response.status}`)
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

/** Appel API brut avec jeton d'accès (nettoyage du run, pas le client généré). */
async function apiFetch(
  token: string,
  method: 'GET' | 'PUT' | 'DELETE',
  path: string,
  body?: Record<string, unknown>,
): Promise<{ status: number; body: Record<string, unknown> }> {
  const response = await fetch(`${API}${path}`, {
    method,
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  })
  let parsed: Record<string, unknown> = {}
  try {
    parsed = (await response.json()) as Record<string, unknown>
  } catch {
    // Corps vide (204) : rien à parser.
  }
  return { status: response.status, body: parsed }
}

/** Date du jour au format ISO (YYYY-MM-DD), fuseau local (comme le formulaire). */
function todayIso(): string {
  const now = new Date()
  const month = String(now.getMonth() + 1).padStart(2, '0')
  const day = String(now.getDate()).padStart(2, '0')
  return `${now.getFullYear()}-${month}-${day}`
}

/** Supprime toute pesée du jour (résidu d'un run précédent) — idempotence. */
async function cleanTodayEntries(): Promise<void> {
  const access = await accessToken(DEMO_USER)
  const today = todayIso()
  const list = await apiFetch(
    access,
    'GET',
    `/api/v1/athletes/${refs.athleteId}/body-weight/?from=${today}&to=${today}`,
  )
  if (list.status !== 200) throw new Error(`f22 : liste des pesées HTTP ${list.status}`)
  const rows = (list.body.results ?? []) as Array<{ id: string }>
  for (const row of rows) {
    const removed = await apiFetch(
      access,
      'DELETE',
      `/api/v1/athletes/${refs.athleteId}/body-weight/${row.id}/`,
    )
    if (removed.status !== 204) throw new Error(`f22 : nettoyage HTTP ${removed.status}`)
  }
}

/** Chargement commun : en-tête de page rendu (timeout allongé — premier chargement
 * sur un serveur Vite frais peut forcer une re-optimisation des dépendances).
 *
 * Coque F24 : l'en-tête est celui de la page « Poids & mensurations » (l'onglet
 * Poids est celui par défaut) — l'assertion porte donc sur le titre de page. */
async function gotoBodyWeight(page: Page): Promise<void> {
  await page.goto('/app/body-weight')
  await expect(page.getByRole('heading', { level: 1, name: 'Poids & mensurations' })).toBeVisible({
    timeout: 30_000,
  })
}

test.describe('F22 : suivi du poids de corps (vrai backend)', () => {
  test.describe.configure({ mode: 'serial' })

  test.beforeAll(async () => {
    // accessToken() se recharge seul en cas de jeton tourné entre deux runs.
    const access = await accessToken(DEMO_USER)

    // Profil athlète du compte de démonstration (aucun id en dur).
    const athletes = await apiFetch(access, 'GET', '/api/v1/athletes/?page=1&page_size=5')
    expect(athletes.status).toBe(200)
    const athleteRows = (athletes.body.results ?? []) as Array<{ id: string; email: string | null }>
    const own = athleteRows.find((row) => row.email === DEMO_USER.email)
    if (!own) throw new Error('f22 : profil athlète du compte de démonstration introuvable')
    refs.athleteId = own.id

    // Nettoyage PRÉALABLE : aucune pesée du jour ne doit traîner d'un run
    // précédent — sinon les assertions d'état de démo ci-dessous échouent
    // (une pesée du jour rend le check-in « non dû ») et le nettoyage ne
    // serait jamais atteint : blocage en chaîne entre les runs.
    await cleanTodayEntries()

    // État de la démo documenté par cette spec : si ces préconditions changent
    // (nouveau seed), la spec doit être mise à jour.
    const progress = await apiFetch(
      access,
      'GET',
      `/api/v1/athletes/${refs.athleteId}/body-weight/progress/`,
    )
    expect(progress.status).toBe(200)
    expect(
      (progress.body.entry_count as number | undefined) ?? 0,
      'démo : pesées attendues (seed Awa)',
    ).toBeGreaterThanOrEqual(1)
    const checkIn = progress.body.check_in as { due?: boolean } | undefined
    expect(checkIn?.due, 'démo Awa : dernière pesée il y a 7 jours → check-in dû').toBe(true)

    // Plan documenté (seed Awa) remis en état : un run interrompu pendant le
    // test « plan » peut avoir laissé une fréquence personnalisée ; la démo
    // doit rester dans son état documenté après chaque run (promesse de
    // l'en-tête). Même payload que le seed — PUT tolérant, jeu complet.
    const plan = await apiFetch(
      access,
      'PUT',
      `/api/v1/athletes/${refs.athleteId}/body-weight/plan/`,
      { target_weight_kg: '71.00', frequency: 'weekly' },
    )
    expect(plan.status, 'démo Awa : plan hebdomadaire restauré').toBe(200)
    expect(plan.body.frequency, 'démo Awa : pesée hebdomadaire').toBe('weekly')

    console.log(`[f22] athlète=${refs.athleteId}`)
  })

  // --- Parcours contre le vrai backend -------------------------------------------

  test('affichage : invitation due, synthèse, courbe, plan et historique', async ({ page }) => {
    await seedSession(page, DEMO_USER)
    await gotoBodyWeight(page)

    // Bandeau d'invitation (check-in dû selon la fréquence du plan).
    await expect(page.getByText('C’est l’heure de se peser')).toBeVisible({ timeout: 30_000 })

    // Synthèse : valeurs servies par le backend (écart à l'objectif en français).
    await expect(page.getByText('Poids actuel')).toBeVisible()
    await expect(page.getByText('Tendance')).toBeVisible()
    await expect(page.getByText(/kg à perdre/)).toBeVisible()

    // Courbe : points rendus + légende objectif.
    await expect(page.locator('.recharts-line-dots circle').first()).toBeVisible({
      timeout: 30_000,
    })
    await expect(page.getByText('Progression du poids')).toBeVisible()

    // Plan effectif (démo Awa : objectif 71 kg, hebdomadaire).
    await expect(page.getByText(/Objectif 71 kg/)).toBeVisible()
    await expect(page.getByText(/Hebdomadaire \(tous les 7 jours\)/)).toBeVisible()

    // Historique : dernière pesée de la démo (note du seed).
    await expect(page.getByText('Historique des pesées')).toBeVisible()
    await expect(page.getByText(/Matin, à jeun/)).toBeVisible()

    // Historique compact : cinq pesées affichées, « Tout afficher » déplie la page
    // courante (la démo Awa porte 10 pesées → le bouton apparaît).
    const historyList = page.getByRole('list', { name: 'Historique des pesées' })
    await expect(historyList.locator('li')).toHaveCount(5)
    const expandButton = page.getByRole('button', { name: /Tout afficher/ })
    await expect(expandButton).toBeVisible()
    await expandButton.click()
    await expect(page.getByRole('button', { name: 'Replier' })).toBeVisible()
    expect(await historyList.locator('li').count()).toBeGreaterThan(5)

    await expect(page.locator('[data-skeleton]')).toHaveCount(0)
    await harvestRefresh(page, DEMO_USER)
  })

  test('créer une pesée du jour (dialogue → POST réel), puis nettoyer', async ({ page }) => {
    await seedSession(page, DEMO_USER)
    await gotoBodyWeight(page)

    await page.getByRole('button', { name: 'Enregistrer une pesée' }).click()
    const dialog = page.getByRole('dialog')
    await expect(dialog).toBeVisible({ timeout: 30_000 })

    await dialog.getByLabel('Poids').fill('71.8')
    await dialog.getByRole('button', { name: 'Enregistrer', exact: true }).click()

    // Dialogue fermé, pesée visible dans l'historique (poids formaté en français).
    await expect(dialog).toBeHidden({ timeout: 30_000 })
    await expect(page.getByText('71,8 kg')).toBeVisible()

    // La pesée du jour est enregistrée → le check-in n'est plus dû : le bandeau
    // disparaît après resynchronisation (invalidation du domaine).
    await expect(page.getByText('C’est l’heure de se peser')).toHaveCount(0, { timeout: 30_000 })

    // Nettoyage : la démo reste dans son état documenté.
    // (Récolte D'ABORD : la page a déjà consommé le jeton en cache — la
    // rotation côté backend blackliste l'ancien, le nettoyage s'en servirait
    // en 401. Pas de récolte après : le nettoyage tourne le jeton côté API,
    // celui de la page est périmé et écraserait le cache.)
    await harvestRefresh(page, DEMO_USER)
    await cleanTodayEntries()
  })

  test('configurer le plan : fréquence personnalisée, quotidienne puis restauration hebdomadaire', async ({
    page,
  }) => {
    // Trois cycles complets (ouverture → saisie → PUT → fermeture) + login et
    // chargement : le budget par défaut (30 s) est trop juste sur une machine
    // lente — même motif que les tests axe/capture de cette spec.
    test.setTimeout(180_000)
    await seedSession(page, DEMO_USER)
    await gotoBodyWeight(page)

    // Ouverture du plan, passage en fréquence personnalisée (intervalle requis).
    await page.getByRole('button', { name: 'Configurer' }).click()
    const dialog = page.getByRole('dialog')
    await expect(dialog).toBeVisible({ timeout: 30_000 })
    await dialog.getByRole('radio', { name: 'Personnalisée' }).click()
    await dialog.getByLabel('Intervalle entre deux pesées').fill('10')
    await dialog.getByRole('button', { name: 'Enregistrer le plan' }).click()
    await expect(dialog).toBeHidden({ timeout: 30_000 })
    await expect(page.getByText(/Personnalisée \(tous les 10 jours\)/)).toBeVisible()

    // Fréquence « quotidien » (liste complète : Quotidien, Hebdomadaire,
    // Bimensuelle, Mensuelle, Personnalisée) — résumé sans parenthèse.
    await page.getByRole('button', { name: 'Configurer' }).click()
    await expect(dialog).toBeVisible({ timeout: 30_000 })
    await dialog.getByRole('radio', { name: 'Quotidien' }).click()
    await dialog.getByRole('button', { name: 'Enregistrer le plan' }).click()
    await expect(dialog).toBeHidden({ timeout: 30_000 })
    await expect(page.getByText(/Objectif 71 kg — Quotidien/)).toBeVisible()

    // Restauration de l'état de démo (hebdomadaire) — la spec ne laisse pas de
    // plan modifié derrière elle.
    await page.getByRole('button', { name: 'Configurer' }).click()
    await expect(dialog).toBeVisible({ timeout: 30_000 })
    await dialog.getByRole('radio', { name: 'Hebdomadaire' }).click()
    await dialog.getByRole('button', { name: 'Enregistrer le plan' }).click()
    await expect(dialog).toBeHidden({ timeout: 30_000 })
    await expect(page.getByText(/Hebdomadaire \(tous les 7 jours\)/)).toBeVisible()

    await harvestRefresh(page, DEMO_USER)
  })

  // --- Captures d'écran (desktop 1440 px / mobile 390 px, clair et sombre) ------

  type CaptureState = {
    id: string
    /** Page chargée avec ses données réelles (bandeau, courbe, historique). */
    ready: (page: Page) => Promise<void>
    /** Interaction après chargement (ouvrir un dialogue…), avec ses attes. */
    interact?: (page: Page) => Promise<void>
  }

  const CAPTURE_STATES: CaptureState[] = [
    {
      id: 'page',
      ready: (page) =>
        expect(page.getByText('C’est l’heure de se peser')).toBeVisible({ timeout: 30_000 }),
    },
    {
      id: 'log-dialog',
      ready: (page) =>
        expect(page.getByText('Historique des pesées')).toBeVisible({ timeout: 30_000 }),
      interact: async (page) => {
        await page.getByRole('button', { name: 'Enregistrer une pesée' }).click()
        await expect(page.getByRole('dialog').getByText('Enregistrer une pesée')).toBeVisible()
      },
    },
    {
      id: 'plan-dialog-custom',
      ready: (page) =>
        expect(page.getByText('Historique des pesées')).toBeVisible({ timeout: 30_000 }),
      interact: async (page) => {
        await page.getByRole('button', { name: 'Configurer' }).click()
        const dialog = page.getByRole('dialog')
        await expect(dialog).toBeVisible()
        await dialog.getByRole('radio', { name: 'Personnalisée' }).click()
        await expect(dialog.getByText('Intervalle entre deux pesées')).toBeVisible()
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
    await gotoBodyWeight(page)
    await state.ready(page)
    if (state.interact) await state.interact(page)
    await expect(page.locator('[data-skeleton]')).toHaveCount(0)
    // Laisse le graphique terminer son rendu avant la capture.
    await page.waitForTimeout(400)

    mkdirSync(OUT_DIR, { recursive: true })
    const file = join(
      OUT_DIR,
      `f22-app-body-weight-${state.id}-${viewport.name}-${colorScheme}.png`,
    )
    await page.screenshot({ path: file, fullPage: true })

    await harvestRefresh(page, DEMO_USER)
  }

  for (const state of CAPTURE_STATES) {
    for (const viewport of VIEWPORTS) {
      for (const colorScheme of ['light', 'dark'] as const) {
        test(`capture ${state.id} / ${viewport.name} / ${colorScheme}`, async ({ page }) => {
          await capture(page, viewport, colorScheme, state)
        })
      }
    }
  }

  // --- Accessibilité (axe) ---------------------------------------------------------
  // Compromis assumé du thème sombre : texte blanc sur rouge destructif (voir les
  // specs F05/F07/F14 — le contraste passe sous le seuil AA pour ce couple précis).
  const DARK_DESTRUCTIVE_COMPROMISE = { bgColor: '#ff453a', fgColor: '#ffffff' }

  async function axeViolations(page: Page, dark: boolean) {
    const results = await new AxeBuilder({ page }).analyze()
    const violations = [...results.violations]
    for (let i = 0; i < violations.length; i += 1) {
      const violation = violations[i]
      if (violation.id !== 'color-contrast' || !dark) continue
      const kept = violation.nodes.filter((node) => {
        const data = node.any.find((c) => c.id === 'color-contrast')?.data
        return !(
          data &&
          data.bgColor === DARK_DESTRUCTIVE_COMPROMISE.bgColor &&
          data.fgColor === DARK_DESTRUCTIVE_COMPROMISE.fgColor
        )
      })
      if (kept.length === 0) violations.splice(i, 1)
      else violations[i] = { ...violation, nodes: kept }
    }
    return violations
  }

  test('axe suivi pondéral (clair, données réelles)', async ({ page }) => {
    test.setTimeout(180_000)
    await page.addInitScript((theme) => window.localStorage.setItem('theme', theme), 'light')
    await page.setViewportSize({ width: 1440, height: 900 })
    await page.emulateMedia({ colorScheme: 'light', reducedMotion: 'reduce' })

    await seedSession(page, DEMO_USER)
    await gotoBodyWeight(page)
    await expect(page.locator('.recharts-line-dots circle').first()).toBeVisible({
      timeout: 30_000,
    })
    const violations = await axeViolations(page, false)
    expect(
      violations.map((v) => `${v.id} (${v.nodes.length})`),
      'axe suivi pondéral (clair)',
    ).toEqual([])

    await harvestRefresh(page, DEMO_USER)
  })

  test('axe suivi pondéral (sombre, données réelles)', async ({ page }) => {
    test.setTimeout(180_000)
    await page.addInitScript((theme) => window.localStorage.setItem('theme', theme), 'dark')
    await page.setViewportSize({ width: 1440, height: 900 })
    await page.emulateMedia({ colorScheme: 'dark', reducedMotion: 'reduce' })

    await seedSession(page, DEMO_USER)
    await gotoBodyWeight(page)
    await expect(page.locator('.recharts-line-dots circle').first()).toBeVisible({
      timeout: 30_000,
    })
    const violations = await axeViolations(page, true)
    expect(
      violations.map((v) => `${v.id} (${v.nodes.length})`),
      'axe suivi pondéral (sombre)',
    ).toEqual([])

    await harvestRefresh(page, DEMO_USER)
  })
})
