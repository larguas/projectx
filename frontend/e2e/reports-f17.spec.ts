import AxeBuilder from '@axe-core/playwright'
import { expect, test, type Page } from '@playwright/test'
import { mkdirSync } from 'node:fs'
import { join } from 'node:path'

// F17 (G2/3) : rapports et exports — parcours complet contre le VRAI backend
// (génération JSON depuis une séance analysée → suivi → liste → détail), captures
// desktop 1440 px / mobile 390 px, thème clair et sombre, fichiers dans
// `.dev/screenshots/`. Idempotent : si un rapport existe déjà (run précédent),
// on ne génère pas de doublon.
const OUT_DIR = join('.dev', 'screenshots')
const API = 'http://127.0.0.1:8000'

const VIEWPORTS = [
  { name: 'desktop', width: 1440, height: 900 },
  { name: 'mobile', width: 390, height: 844 },
] as const

// Compte de démonstration (make demo-data), e-mail vérifié.
const DEMO_ATHLETE = { email: 'athlete@demo.local', password: 'Demo-Sportif-2026' }

interface Tokens {
  access: string
  refresh: string
}

// Le login est throttlé (10/min/IP) : une seule paire de jetons par run de fichier.
// Le refresh est récolté après chaque test (rotation + blacklist côté backend) ;
// l'access ne tourne pas et suffit pour les appels d'API de découverte.
let cachedTokens: Tokens | null = null

async function login(): Promise<Tokens> {
  if (cachedTokens) return cachedTokens
  const deadline = Date.now() + 120_000
  for (;;) {
    const response = await fetch(`${API}/api/v1/auth/login/`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(DEMO_ATHLETE),
    })
    if (response.ok) {
      cachedTokens = (await response.json()) as Tokens
      return cachedTokens
    }
    // 429 : le budget a été consommé par un run précédent, on attend et réessaie.
    if (response.status === 429 && Date.now() < deadline) {
      await new Promise((resolve) => setTimeout(resolve, 5_000))
      continue
    }
    throw new Error(`login : ${DEMO_ATHLETE.email} HTTP ${response.status}`)
  }
}

/**
 * Session pré-établie : refresh token posé dans localStorage avant tout chargement.
 * Le script est CONDITIONNEL : le backend fait tourner le refresh à chaque
 * restauration (rotation + blacklist), il ne faut donc jamais réécrire un jeton
 * plus frais déjà présent après une navigation au sein du même test.
 */
async function seedSession(page: Page): Promise<void> {
  const { refresh } = await login()
  await page.addInitScript((token) => {
    if (window.localStorage.getItem('emg.auth.refresh') === null) {
      window.localStorage.setItem('emg.auth.refresh', token)
    }
  }, refresh)
}

/** En fin de test : récolte le dernier jeton tourné pour chaîner le test suivant. */
async function harvestRefresh(page: Page): Promise<void> {
  const current = await page.evaluate(() => window.localStorage.getItem('emg.auth.refresh'))
  if (current && cachedTokens) cachedTokens = { ...cachedTokens, refresh: current }
}

// Chaque chargement de page fait tourner le refresh token (rotation + blacklist) :
// on récolte donc le jeton le plus frais APRÈS chaque test, sinon les tests
// suivants seederaient un jeton déjà invalidé et retomberaient sur /login.
test.afterEach(async ({ page }) => {
  await harvestRefresh(page)
})

// --- Découverte des données de démonstration (API, idempotent) ------------------
interface ReportRef {
  sessionId: string
  reportId: string
}

/** ID du propre profil sportif (le seul avec un e-mail dans la liste visible). */
async function ownAthleteId(): Promise<string> {
  const { access } = await login()
  const response = await fetch(`${API}/api/v1/athletes/?page=1&page_size=20`, {
    headers: { Authorization: `Bearer ${access}` },
  })
  if (!response.ok) throw new Error(`ownAthleteId : HTTP ${response.status}`)
  const body = (await response.json()) as {
    results: Array<{ id: string; email: string | null }>
  }
  const own = body.results.find((athlete) => athlete.email !== null)
  if (!own) throw new Error('ownAthleteId : aucun profil visible avec e-mail')
  return own.id
}

/** Premier rapport existant de l'athlète (les runs précédents en créent un). */
async function findExistingReport(): Promise<ReportRef | null> {
  const { access } = await login()
  const athleteId = await ownAthleteId()
  const response = await fetch(
    `${API}/api/v1/reports/?athlete_id=${athleteId}&page=1&page_size=1`,
    { headers: { Authorization: `Bearer ${access}` } },
  )
  if (!response.ok) throw new Error(`findExistingReport : HTTP ${response.status}`)
  const body = (await response.json()) as {
    count: number
    results: Array<{ id: string; session_id: string }>
  }
  if (body.count === 0 || body.results.length === 0) return null
  return { sessionId: body.results[0].session_id, reportId: body.results[0].id }
}

/** Séance terminée la plus récente AVEC un run d'analyse abouti. */
async function findAnalyzedCompletedSessionId(): Promise<string> {
  const { access } = await login()
  const headers = { Authorization: `Bearer ${access}` }
  const athleteId = await ownAthleteId()
  const response = await fetch(
    `${API}/api/v1/sessions/?athlete=${athleteId}&status=completed&sort_by=started_at&order=desc&page_size=10`,
    { headers },
  )
  if (!response.ok) throw new Error(`findAnalyzedCompletedSessionId : HTTP ${response.status}`)
  const body = (await response.json()) as { results: Array<{ id: string }> }

  for (const session of body.results) {
    const runsResponse = await fetch(`${API}/api/v1/sessions/${session.id}/analytics/runs/`, {
      headers,
    })
    if (!runsResponse.ok) continue
    const runs = (await runsResponse.json()) as Array<{ id: string; status?: string }>
    if (runs.some((run) => run.status === 'succeeded')) return session.id
  }
  throw new Error('findAnalyzedCompletedSessionId : aucune séance terminée analysée')
}

/**
 * Génère un rapport JSON via l'API et attend sa complétion (worker). Utilisé
 * pour les captures quand aucun rapport n'existe encore — le parcours UI de la
 * génération est couvert par le test fonctionnel ci-dessous.
 */
async function generateReportViaApi(): Promise<ReportRef> {
  const { access } = await login()
  const headers = { Authorization: `Bearer ${access}`, 'Content-Type': 'application/json' }
  const sessionId = await findAnalyzedCompletedSessionId()
  const created = await fetch(`${API}/api/v1/sessions/${sessionId}/reports/`, {
    method: 'POST',
    headers,
    body: JSON.stringify({ format: 'json' }),
  })
  if (created.status !== 201) throw new Error(`generateReportViaApi : HTTP ${created.status}`)
  const report = (await created.json()) as { id: string }

  // Suivi du rapport jusqu'à complétion (le worker traite en quelques secondes).
  const deadline = Date.now() + 180_000
  for (;;) {
    const detail = await fetch(`${API}/api/v1/reports/${report.id}/`, {
      headers: { Authorization: `Bearer ${access}` },
    })
    if (!detail.ok) throw new Error(`generateReportViaApi : détail HTTP ${detail.status}`)
    const body = (await detail.json()) as { status: string; error?: string | null }
    if (body.status === 'completed') return { sessionId, reportId: report.id }
    if (body.status === 'failed') throw new Error(`generateReportViaApi : ${body.error ?? 'échec'}`)
    if (Date.now() > deadline) throw new Error('generateReportViaApi : timeout de complétion')
    await new Promise((resolve) => setTimeout(resolve, 2_000))
  }
}

/** Assure l'existence d'un rapport terminé (idempotent entre runs). */
async function ensureCompletedReport(): Promise<ReportRef> {
  return (await findExistingReport()) ?? (await generateReportViaApi())
}

/** Lien vers le détail d'un rapport (nom accessible = date affichée, convention F10). */
function reportDetailLink(page: Page) {
  return page.locator('a[href^="/app/reports/"]').first()
}

// --- Parcours fonctionnel -------------------------------------------------------
test.describe('Rapports & exports (F17) — parcours contre le vrai backend', () => {
  test('génération depuis une séance → suivi → liste + détail', async ({ page }) => {
    // Worker : génération du rapport JSON — bien au-delà du timeout de 30 s.
    test.setTimeout(240_000)
    const existing = await findExistingReport()
    await seedSession(page)

    if (!existing) {
      // Premier run : parcours UI complet depuis la séance terminée analysée.
      const sessionId = await findAnalyzedCompletedSessionId()
      await page.goto(`/app/sessions/${sessionId}`)
      await expect(
        page.getByRole('heading', { level: 2, name: 'Rapports & exports' }),
      ).toBeVisible()

      await page.getByRole('button', { name: 'JSON' }).click()
      const tracking = page.locator('[data-testid="report-tracking"]')
      await expect(tracking).toBeVisible()
      // Le statut devient « Terminé » (worker ~quelques secondes), puis le
      // téléchargement authentifié est proposé.
      await expect(tracking.getByText('Terminé', { exact: true })).toBeVisible({
        timeout: 180_000,
      })
      await expect(page.getByRole('button', { name: 'Télécharger le rapport' })).toBeVisible()
    }

    // La liste affiche le rapport ; le détail est accessible avec son téléchargement.
    await page.goto('/app/reports')
    const link = reportDetailLink(page)
    await expect(link).toBeVisible({ timeout: 15_000 })
    await link.click()
    await expect(page).toHaveURL(/\/app\/reports\/[0-9a-f-]{36}$/)
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Rapport de séance')
    await expect(page.getByRole('button', { name: 'Télécharger le rapport' })).toBeVisible()
  })
})

// --- Captures des écrans F17 -----------------------------------------------------
const SCREENSHOT_STATES = ['reports-list', 'report-detail', 'session-reports'] as const
type ScreenshotState = (typeof SCREENSHOT_STATES)[number]

async function captureState(
  page: Page,
  state: ScreenshotState,
  viewport: (typeof VIEWPORTS)[number],
  colorScheme: 'light' | 'dark',
): Promise<void> {
  await page.addInitScript((theme) => window.localStorage.setItem('theme', theme), colorScheme)
  await page.setViewportSize({ width: viewport.width, height: viewport.height })
  await page.emulateMedia({ colorScheme, reducedMotion: 'reduce' })

  await seedSession(page)

  if (state === 'reports-list') {
    await ensureCompletedReport()
    await page.goto('/app/reports')
    await expect(reportDetailLink(page)).toBeVisible({ timeout: 15_000 })
  } else if (state === 'report-detail') {
    const report = await ensureCompletedReport()
    await page.goto(`/app/reports/${report.reportId}`)
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Rapport de séance')
    await expect(page.getByRole('button', { name: 'Télécharger le rapport' })).toBeVisible()
  } else {
    const sessionId =
      (await findExistingReport())?.sessionId ?? (await generateReportViaApi()).sessionId
    await page.goto(`/app/sessions/${sessionId}`)
    // La carte « Rapports & exports » est rendue pour une séance terminée.
    await expect(page.getByRole('heading', { level: 2, name: 'Rapports & exports' })).toBeVisible()
    await expect(page.getByRole('button', { name: 'JSON' })).toBeVisible()
  }

  mkdirSync(OUT_DIR, { recursive: true })
  const file = join(OUT_DIR, `f17-${state}-${viewport.name}-${colorScheme}.png`)
  await page.screenshot({ path: file, fullPage: true })
}

for (const viewport of VIEWPORTS) {
  for (const colorScheme of ['light', 'dark'] as const) {
    for (const state of SCREENSHOT_STATES) {
      test(`capture ${state} / ${viewport.name} / ${colorScheme}`, async ({ page }) => {
        await captureState(page, state, viewport, colorScheme)
      })
    }
  }
}

// --- Accessibilité ----------------------------------------------------------------
// Compromis documenté (en-tête de tokens.css, repris de la spec F07) : le bouton
// destructif du thème sombre (#ff453a) avec texte blanc fait 3.41 — sous AA (4.5)
// mais au-dessus du seuil 3:1 exigé pour les composants UI. On filtre uniquement
// ce cas précis ; tout autre échec de contraste reste bloquant.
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
  test(`axe rapports ${colorScheme}`, async ({ page }) => {
    await page.addInitScript((theme) => window.localStorage.setItem('theme', theme), colorScheme)
    await page.emulateMedia({ colorScheme, reducedMotion: 'reduce' })
    await seedSession(page)

    // Liste des rapports.
    await ensureCompletedReport()
    await page.goto('/app/reports')
    await expect(reportDetailLink(page)).toBeVisible({ timeout: 15_000 })
    let violations = await axeViolations(page, colorScheme === 'dark')
    expect(violations, `axe reports-list (${colorScheme})`).toEqual([])

    // Détail du premier rapport.
    const report = (await findExistingReport()) as ReportRef
    await page.goto(`/app/reports/${report.reportId}`)
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Rapport de séance')
    violations = await axeViolations(page, colorScheme === 'dark')
    expect(violations, `axe report-detail (${colorScheme})`).toEqual([])
  })
}
