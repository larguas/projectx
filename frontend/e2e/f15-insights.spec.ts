import AxeBuilder from '@axe-core/playwright'
import { expect, test, type Page } from '@playwright/test'
import { mkdirSync } from 'node:fs'
import { join } from 'node:path'

// F15 : insights + assistant contre le VRAI backend (données de démonstration).
// La séance analysée provient de `make demo-data` (id connu, sinon balayage des
// séances terminées les plus récentes jusqu'à `GET /sessions/{id}/insights/` →
// 200) — cette spec ne déclenche JAMAIS d'analyse fraîche. L'assistant est activé
// sur la pile de dev (drapeau AI_ASSISTANT_ENABLED), asserté dans le beforeAll.
const OUT_DIR = join('.dev', 'screenshots')
const API = 'http://127.0.0.1:8000'

const VIEWPORTS = [
  { name: 'desktop', width: 1440, height: 900 },
  { name: 'mobile', width: 390, height: 844 },
] as const

// Compte de démonstration (make demo-data), e-mail vérifié.
const DEMO_USER = { email: 'athlete@demo.local', password: 'Demo-Sportif-2026' }

// Séance analysée connue ; repli = balayage des séances terminées.
const KNOWN_ANALYZED_SESSION = 'd79d9adb-359c-4679-8a7e-1cb0178916b9'

const refs: { sessionId: string } = { sessionId: '' }

// Le login est throttlé : un refresh token par compte, mis en cache pour la durée
// du run de fichier (tests séquentiels) et récolté après chaque test (rotation +
// blacklist côté backend).
const refreshCache: Record<string, string | null> = { [DEMO_USER.email]: null }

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
    throw new Error(`f15 : login ${account.email} HTTP ${response.status}`)
  }
}

/** Session pré-établie : refresh token posé dans localStorage avant tout chargement. */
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

/** Refresh → access du compte courant (met le cache à jour pour la suite). */
async function accessToken(account: { email: string; password: string }): Promise<string> {
  const refresh = await getRefreshToken(account)
  const response = await fetch(`${API}/api/v1/auth/refresh/`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ refresh }),
  })
  if (!response.ok) throw new Error(`accessToken : refresh HTTP ${response.status}`)
  const { access, refresh: rotated } = (await response.json()) as {
    access: string
    refresh: string
  }
  refreshCache[account.email] = rotated
  return access
}

/** Appel API brut avec jeton d'accès (fixtures du run, pas le client généré). */
async function apiFetch(
  token: string,
  method: 'GET' | 'POST',
  path: string,
  body?: unknown,
): Promise<{ status: number; body: Record<string, unknown> }> {
  const response = await fetch(`${API}${path}`, {
    method,
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: body === undefined ? undefined : JSON.stringify(body),
  })
  let parsed: Record<string, unknown> = {}
  try {
    parsed = (await response.json()) as Record<string, unknown>
  } catch {
    // Corps vide : rien à parser.
  }
  return { status: response.status, body: parsed }
}

/** Chargement du détail de séance + onglet Insights (h1 rendu, timeout allongé). */
async function gotoInsights(page: Page): Promise<void> {
  await page.goto(`/app/sessions/${refs.sessionId}?tab=insights`)
  await expect(page.getByRole('heading', { level: 1 }).first()).toBeVisible({ timeout: 30_000 })
}

/**
 * Les h3 des cartes d'insights vivent dans le panneau d'onglet actif : la carte
 * « Rapports & exports » hors onglets (F17) porte aussi des h3, une recherche
 * page entière les compterait.
 */
function insightCardHeadings(page: Page) {
  return page.getByRole('tabpanel').getByRole('heading', { level: 3 })
}

test.describe('F15 : insights + assistant (vrai backend)', () => {
  test.describe.configure({ mode: 'serial' })

  test.beforeAll(async () => {
    let access: string
    try {
      access = await accessToken(DEMO_USER)
    } catch {
      // Jeton éventuellement blacklisté/tourné par un run précédent : login frais.
      refreshCache[DEMO_USER.email] = null
      access = await accessToken(DEMO_USER)
    }

    // Séance analysée : id connu, sinon les séances terminées les plus récentes.
    const candidates: string[] = [KNOWN_ANALYZED_SESSION]
    const sessions = await apiFetch(
      access,
      'GET',
      '/api/v1/sessions/?page=1&page_size=50&status=completed',
    )
    expect(sessions.status).toBe(200)
    const rows = (sessions.body.results ?? []) as Array<{ id: string; started_at: string | null }>
    rows.sort((a, b) => (b.started_at ?? '').localeCompare(a.started_at ?? ''))
    for (const row of rows) if (!candidates.includes(row.id)) candidates.push(row.id)

    let insightTypes: string[] = []
    let caveatCodes: string[] = []
    for (const id of candidates) {
      const insights = await apiFetch(access, 'GET', `/api/v1/sessions/${id}/insights/`)
      if (insights.status !== 200) continue
      refs.sessionId = id
      const items = (insights.body.insights ?? []) as Array<{ type: string; caveats?: string[] }>
      insightTypes = items.map((item) => item.type)
      caveatCodes = items.flatMap((item) => item.caveats ?? [])
      break
    }
    if (!refs.sessionId) throw new Error('f15 : aucune séance analysée avec insights en démo')

    // État de la démo documenté par cette spec (comme F14 pour `identical`).
    expect(insightTypes, 'démo : les cinq types d’insights attendus').toHaveLength(5)
    expect(caveatCodes, 'démo : réserve no_applicable_calibration attendue').toContain(
      'no_applicable_calibration',
    )

    // Assistant activé sur la pile de dev (drapeau AI_ASSISTANT_ENABLED).
    const status = await apiFetch(access, 'GET', '/api/v1/assistant/')
    expect(status.status).toBe(200)
    expect(status.body.enabled, 'démo : assistant attendu actif').toBe(true)

    console.log(`[f15] séance=${refs.sessionId.slice(0, 8)}…`)
  })

  // --- Parcours contre le vrai backend -------------------------------------------

  test('insights : 5 cartes dans l’ordre du contrat, réserves et version visibles', async ({
    page,
  }) => {
    await seedSession(page, DEMO_USER)
    await page.goto(`/app/sessions/${refs.sessionId}`)
    await expect(page.getByRole('heading', { level: 1 }).first()).toBeVisible()

    // Onglet « Insights » : l'URL porte le paramètre.
    await page.getByRole('tab', { name: 'Insights' }).click()
    await expect(page).toHaveURL(/tab=insights/)

    // En-tête : titre + version de l'algorithme fournie par le backend.
    await expect(page.getByRole('heading', { name: 'Insights' })).toBeVisible({ timeout: 30_000 })
    await expect(page.getByText(/Version de l’algorithme/)).toBeVisible()

    // Ordre fixe : muscle → movement → fatigue → balance → progress.
    const cardHeadings = insightCardHeadings(page)
    await expect(cardHeadings).toHaveCount(5)
    expect(await cardHeadings.allTextContents()).toEqual([
      'Activité musculaire',
      'Mouvement',
      'Indicateur de fatigue',
      'Équilibre gauche/droite',
      'Progression vs séance précédente',
    ])

    // Données insuffisantes : énoncé explicite, sans interprétation (démo).
    await expect(page.getByText('Données insuffisantes')).toBeVisible()
    await expect(page.getByText(/pas assez de données pour calculer/)).toBeVisible()

    // Réserves du backend localisées (CaveatList) — réserve attendue en démo.
    await expect(page.getByText('Réserves de lecture').first()).toBeVisible()
    await expect(page.getByText(/Aucune calibration applicable/).first()).toBeVisible()

    // Assistant présent : titre + bannière permanente « pas un avis médical ».
    await expect(page.getByRole('heading', { name: 'Assistant' })).toBeVisible()
    await expect(page.getByText(/pas de conseil médical/)).toBeVisible()

    await expect(page.locator('[data-skeleton]')).toHaveCount(0)
    await harvestRefresh(page, DEMO_USER)
  })

  test('assistant : suggestion → réponse structurée avec sources des données', async ({ page }) => {
    await seedSession(page, DEMO_USER)
    await gotoInsights(page)
    await expect(insightCardHeadings(page).first()).toBeVisible({ timeout: 30_000 })

    // Première suggestion (muscle_load), contexte « Cette séance » par défaut.
    await page.getByRole('button', { name: 'Quels muscles ont été les plus sollicités ?' }).click()

    // La conversation est dans le log ARIA : réponse + sources qu'elle cite.
    const log = page.getByRole('log')
    await expect(log.getByText('Sources des données')).toBeVisible({ timeout: 30_000 })
    await expect(log.getByText('Séance', { exact: true })).toBeVisible()
    await expect(log.getByText('Insights', { exact: true })).toBeVisible()

    // Bannière permanente toujours visible après la réponse.
    await expect(page.getByText(/pas de conseil médical/)).toBeVisible()

    await expect(page.locator('[data-skeleton]')).toHaveCount(0)
    await harvestRefresh(page, DEMO_USER)
  })

  test('assistant : refus médical → message dédié, jamais d’erreur technique', async ({ page }) => {
    await seedSession(page, DEMO_USER)
    await gotoInsights(page)
    await expect(insightCardHeadings(page).first()).toBeVisible({ timeout: 30_000 })

    // Mot-clé médical (« blessure ») : refus testé AVANT la classification (F12).
    const input = page.getByLabel('Posez une question sur votre entraînement…')
    await input.fill('Est-ce que j’ai une blessure ?')
    await page.getByRole('button', { name: 'Poser la question' }).click()

    const log = page.getByRole('log')
    await expect(log.getByText(/questions de santé ou médicales/)).toBeVisible({ timeout: 30_000 })
    // Jamais d'erreur technique ni de corps de réponse.
    await expect(log.getByText('Votre question n’a pas pu être traitée.')).toHaveCount(0)
    await expect(log.getByText('Sources des données')).toHaveCount(0)

    await harvestRefresh(page, DEMO_USER)
  })

  // --- Captures d’écran (desktop 1440 px / mobile 390 px, clair et sombre) ------

  type CaptureState = {
    id: string
    ready: (page: Page) => Promise<void>
    /** Interaction après le chargement de base (tour d'assistant). */
    interact?: (page: Page) => Promise<void>
  }

  const cardsReady = (page: Page) =>
    expect(insightCardHeadings(page).first()).toBeVisible({ timeout: 30_000 })

  const CAPTURE_STATES: CaptureState[] = [
    { id: 'insights-cards', ready: cardsReady },
    {
      id: 'assistant-answer',
      ready: cardsReady,
      interact: async (page) => {
        await page
          .getByRole('button', { name: 'Quels muscles ont été les plus sollicités ?' })
          .click()
        const log = page.getByRole('log')
        await expect(log.getByText('Sources des données')).toBeVisible({ timeout: 30_000 })
      },
    },
    {
      id: 'assistant-medical-refusal',
      ready: cardsReady,
      interact: async (page) => {
        const input = page.getByLabel('Posez une question sur votre entraînement…')
        await input.fill('Est-ce que j’ai une blessure ?')
        await page.getByRole('button', { name: 'Poser la question' }).click()
        await expect(
          page.getByRole('log').getByText(/questions de santé ou médicales/),
        ).toBeVisible({
          timeout: 30_000,
        })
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
    await gotoInsights(page)
    await state.ready(page)
    if (state.interact) await state.interact(page)
    await expect(page.locator('[data-skeleton]')).toHaveCount(0)
    // Laisse les transitions terminer avant la capture.
    await page.waitForTimeout(400)

    mkdirSync(OUT_DIR, { recursive: true })
    const file = join(OUT_DIR, `f15-app-insights-${state.id}-${viewport.name}-${colorScheme}.png`)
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
  // specs F05/F07 — le contraste passe sous le seuil AA pour ce couple précis).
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

  test('axe insights (clair, données réelles)', async ({ page }) => {
    // Navigation complète + analyse axe : au-delà du timeout par défaut.
    test.setTimeout(180_000)
    await page.addInitScript((theme) => window.localStorage.setItem('theme', theme), 'light')
    await page.setViewportSize({ width: 1440, height: 900 })
    await page.emulateMedia({ colorScheme: 'light', reducedMotion: 'reduce' })

    await seedSession(page, DEMO_USER)
    await gotoInsights(page)
    await cardsReady(page)
    await expect(page.getByRole('heading', { name: 'Assistant' })).toBeVisible()
    const violations = await axeViolations(page, false)
    expect(
      violations.map((v) => `${v.id} (${v.nodes.length})`),
      'axe insights (clair)',
    ).toEqual([])

    await harvestRefresh(page, DEMO_USER)
  })

  test('axe insights (sombre, données réelles)', async ({ page }) => {
    test.setTimeout(180_000)
    await page.addInitScript((theme) => window.localStorage.setItem('theme', theme), 'dark')
    await page.setViewportSize({ width: 1440, height: 900 })
    await page.emulateMedia({ colorScheme: 'dark', reducedMotion: 'reduce' })

    await seedSession(page, DEMO_USER)
    await gotoInsights(page)
    await cardsReady(page)
    await expect(page.getByRole('heading', { name: 'Assistant' })).toBeVisible()
    const violations = await axeViolations(page, true)
    expect(
      violations.map((v) => `${v.id} (${v.nodes.length})`),
      'axe insights (sombre)',
    ).toEqual([])

    await harvestRefresh(page, DEMO_USER)
  })

  test('axe assistant — réponse avec sources (clair)', async ({ page }) => {
    test.setTimeout(180_000)
    await page.addInitScript((theme) => window.localStorage.setItem('theme', theme), 'light')
    await page.setViewportSize({ width: 1440, height: 900 })
    await page.emulateMedia({ colorScheme: 'light', reducedMotion: 'reduce' })

    await seedSession(page, DEMO_USER)
    await gotoInsights(page)
    await cardsReady(page)
    // Tour d'assistant : la réponse citant ses sources est rendue avant l'analyse.
    await page.getByRole('button', { name: 'Quels muscles ont été les plus sollicités ?' }).click()
    const log = page.getByRole('log')
    await expect(log.getByText('Sources des données')).toBeVisible({ timeout: 30_000 })
    const violations = await axeViolations(page, false)
    expect(
      violations.map((v) => `${v.id} (${v.nodes.length})`),
      'axe assistant (clair)',
    ).toEqual([])

    await harvestRefresh(page, DEMO_USER)
  })
})
