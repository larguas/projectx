import AxeBuilder from '@axe-core/playwright'
import { expect, test, type Page } from '@playwright/test'
import { mkdirSync } from 'node:fs'
import { join } from 'node:path'

// F11 : onglet « Analyse » contre le VRAI backend. Les endpoints de la feature 09
// existent dans le contrat OpenAPI (`GET /sessions/{id}/analytics/`,
// `…/analytics/runs/` + relance) et répondent en local, mais AUCUNE séance de
// démonstration n'a de run d'analyse (le simulateur F07/F08 n'est pas implémenté)
// : l'endpoint renvoie 404 `no_run` et l'onglet affiche l'état vide honnête
// « Aucune analyse pour cette séance » (`analytics-empty`), sans aucune donnée
// inventée. Le déclencheur « Retraiter » est masqué car la séance de démo n'est
// pas terminée. Les états avec données sont couverts par les tests unitaires MSW
// (fixtures `// MOCK(backend-09)`). Ce spec vérifie l'état réel sur une séance
// idempotente par marqueur `notes` stable. `DELETE /sessions/{id}/` existe dans
// le contrat mais est volontairement non utilisé : on garde un jeu de données
// stable entre les runs. Captures desktop 1440 px / mobile 390 px, thème clair
// et sombre.
const OUT_DIR = join('.dev', 'screenshots')
const API = 'http://127.0.0.1:8000'

const VIEWPORTS = [
  { name: 'desktop', width: 1440, height: 900 },
  { name: 'mobile', width: 390, height: 844 },
] as const

// Compte de démonstration (make demo-data), e-mail vérifié.
const DEMO_ATHLETE = { email: 'athlete@demo.local', password: 'Demo-Sportif-2026' }

type DemoAccount = { email: string; password: string }

// Marqueur `notes` stable de la séance E2E F11 (voir en-tête du fichier).
const MARKER_F11 = 'E2E F11'

// Références des données, résolues dans le beforeAll.
const refs: {
  athleteId: string | null
  sessionId: string | null
} = {
  athleteId: null,
  sessionId: null,
}

// Le login est throttlé (10/min/IP) : un refresh token par compte, mis en cache
// pour la durée du run de fichier (les tests d'un même fichier sont séquentiels)
// et récolté après chaque test (rotation + blacklist côté backend).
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
    // 429 : le budget a été consommé par un run précédent, on attend et réessaie.
    if (response.status === 429 && Date.now() < deadline) {
      await new Promise((resolve) => setTimeout(resolve, 5_000))
      continue
    }
    throw new Error(`f11 : login ${account.email} HTTP ${response.status}`)
  }
}

/**
 * Session pré-établie : refresh token posé dans localStorage avant tout chargement.
 * Le script est CONDITIONNEL : le backend fait tourner le refresh à chaque
 * restauration (rotation + blacklist), il ne faut donc jamais réécrire un jeton
 * plus frais déjà présent après une navigation au sein du même test.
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

/** Refresh → access du compte courant (met le cache à jour pour la suite). */
async function accessToken(account: DemoAccount): Promise<string> {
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
  method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE',
  path: string,
  body?: unknown,
): Promise<{ status: number; body: Record<string, unknown> }> {
  const url = path.startsWith('http') ? path : `${API}${path}`
  const response = await fetch(url, {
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

/** Toutes les séances visibles par le compte (suit la pagination du backend). */
async function listAllSessions(token: string): Promise<Array<Record<string, unknown>>> {
  const rows: Array<Record<string, unknown>> = []
  let url: string | null = '/api/v1/sessions/?page_size=100&page=1'
  while (url !== null) {
    const page = await apiFetch(token, 'GET', url)
    if (page.status !== 200) throw new Error(`listAllSessions : HTTP ${page.status}`)
    rows.push(...(page.body.results as Array<Record<string, unknown>>))
    url = (page.body.next ?? null) as string | null
  }
  return rows
}

/**
 * Séance idempotente : si une séance porte déjà le marqueur dans `notes`, elle
 * est réutilisée ; sinon elle est créée. Les séances étant permanentes, c'est
 * le seul moyen de garder un jeu de données stable entre les runs.
 */
async function ensureSession(
  token: string,
  existing: Array<Record<string, unknown>>,
  marker: string,
  body: Record<string, unknown>,
): Promise<Record<string, unknown>> {
  const found = existing.find((row) => typeof row.notes === 'string' && row.notes.includes(marker))
  if (found !== undefined) return found
  const created = await apiFetch(token, 'POST', '/api/v1/sessions/', body)
  expect(created.status).toBe(201)
  return created.body
}

test.describe('F11 : analyse de séance (vrai backend)', () => {
  test.describe.configure({ mode: 'serial' })

  test.beforeAll(async () => {
    const access = await accessToken(DEMO_ATHLETE)

    // Sportif démo = propre profil (seul athlète avec une e-mail).
    const athletes = await apiFetch(access, 'GET', '/api/v1/athletes/?page_size=200')
    expect(athletes.status).toBe(200)
    const self = (athletes.body.results as Array<Record<string, unknown>>).find(
      (row) => row.email === DEMO_ATHLETE.email,
    )
    expect(self?.id).toBeTruthy()
    refs.athleteId = String(self!.id)

    // Séance dédiée F11 : entraînement sans placement, aucun run d'analyse
    // n'existe sur les données de démo — l'onglet doit afficher l'état honnête.
    const all = await listAllSessions(access)
    refs.sessionId = String(
      (
        await ensureSession(access, all, MARKER_F11, {
          athlete: refs.athleteId,
          session_type: 'training',
          notes: MARKER_F11,
        })
      ).id,
    )

    console.log(`[f11] séance=${refs.sessionId.slice(0, 8)}`)
  })

  test('onglet Analyse : état vide honnête (404 no_run, aucun run de démo)', async ({ page }) => {
    await seedSession(page, DEMO_ATHLETE)
    await page.goto(`/app/sessions/${refs.sessionId}`)

    // Le détail charge (onglet Résumé par défaut).
    await expect(page.getByRole('heading', { level: 1 }).first()).toBeVisible()

    // Onglet « Analyse » : l'URL porte le paramètre, l'état vide honnête s'affiche.
    await page.getByRole('tab', { name: 'Analyse' }).click()
    await expect(page).toHaveURL(/tab=analysis/)

    const empty = page.getByTestId('analytics-empty')
    await expect(empty).toBeVisible()
    await expect(empty).toContainText('Aucune analyse pour cette séance')
    await expect(empty).toContainText(
      "Cette séance n'a pas encore produit de résultats d'analyse (séance incomplète ou non traitée).",
    )

    // Séance `created` (non terminée) : le déclencheur « Retraiter » est masqué.
    await expect(page.getByTestId('analytics-reprocess-trigger')).toHaveCount(0)
    // Aucune donnée d'analyse n'est présentée (pas de cartes ni de tableau).
    await expect(page.getByText('RMS')).toHaveCount(0)

    await harvestRefresh(page, DEMO_ATHLETE)
  })

  // --- Captures d’écran (desktop 1440 px / mobile 390 px, clair et sombre) ------

  async function captureAnalysisTab(
    page: Page,
    viewport: (typeof VIEWPORTS)[number],
    colorScheme: 'light' | 'dark',
  ): Promise<void> {
    await page.addInitScript((theme) => window.localStorage.setItem('theme', theme), colorScheme)
    await page.setViewportSize({ width: viewport.width, height: viewport.height })
    await page.emulateMedia({ colorScheme, reducedMotion: 'reduce' })

    await seedSession(page, DEMO_ATHLETE)
    await page.goto(`/app/sessions/${refs.sessionId}?tab=analysis`)
    // Chaque écran a un h1 (PageHeader de la coque).
    await expect(page.getByRole('heading', { level: 1 }).first()).toBeVisible()
    // Le contenu réel doit être chargé (et non un squelette) avant la capture.
    await expect(page.getByTestId('analytics-empty')).toBeVisible()
    // Attendre la disparition de tous les squelettes : capture de l'état chargé.
    await expect(page.locator('[data-skeleton]')).toHaveCount(0)

    mkdirSync(OUT_DIR, { recursive: true })
    const file = join(OUT_DIR, `f11-app-sessions-analysis-${viewport.name}-${colorScheme}.png`)
    await page.screenshot({ path: file, fullPage: true })

    await harvestRefresh(page, DEMO_ATHLETE)
  }

  for (const viewport of VIEWPORTS) {
    for (const colorScheme of ['light', 'dark'] as const) {
      test(`capture onglet Analyse / ${viewport.name} / ${colorScheme}`, async ({ page }) => {
        await captureAnalysisTab(page, viewport, colorScheme)
      })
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

  for (const colorScheme of ['light', 'dark'] as const) {
    test(`axe onglet Analyse ${colorScheme} (sportif)`, async ({ page }) => {
      // Navigation complète + analyse axe : au-delà du timeout par défaut.
      test.setTimeout(180_000)
      await page.addInitScript((theme) => window.localStorage.setItem('theme', theme), colorScheme)
      await page.setViewportSize({ width: 1440, height: 900 })
      await page.emulateMedia({ colorScheme, reducedMotion: 'reduce' })

      await seedSession(page, DEMO_ATHLETE)
      await page.goto(`/app/sessions/${refs.sessionId}?tab=analysis`)
      await expect(page.getByRole('heading', { level: 1 }).first()).toBeVisible()
      await expect(page.getByTestId('analytics-empty')).toBeVisible()
      const violations = await axeViolations(page, colorScheme === 'dark')
      expect(
        violations.map((v) => `${v.id} (${v.nodes.length})`),
        `axe Analyse (${colorScheme})`,
      ).toEqual([])

      await harvestRefresh(page, DEMO_ATHLETE)
    })
  }
})
