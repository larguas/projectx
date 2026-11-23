import AxeBuilder from '@axe-core/playwright'
import { expect, test, type Page } from '@playwright/test'
import { mkdirSync } from 'node:fs'
import { join } from 'node:path'

// F14 : comparaisons / progression / équilibre contre le VRAI backend (données
// de démonstration). Les séances démo ne couvrent que le niveau `identical`
// (même setup, même appareil, aucune calibration) : les quatre autres niveaux
// de comparabilité et l'équilibre « comparable » sont capturés avec des réponses
// mockées (`page.route`), marquées MOCK — jamais présentées comme des données
// réelles (voir docs/MOCKS.md).
//
// États réels vérifiés sur la démo :
// - comparer : deux séances terminées → niveau `identical`, indicateurs côte à
//   côte avec écart chiffré (runs d'analyse présents) ;
// - progression : 14 séances analysées, série unique `identical` ;
// - équilibre : période démo non comparable (pas de placement détaillé ni de
//   calibration MVC) → conditions visibles, aucune conclusion.
const OUT_DIR = join('.dev', 'screenshots')
const API = 'http://127.0.0.1:8000'

const VIEWPORTS = [
  { name: 'desktop', width: 1440, height: 900 },
  { name: 'mobile', width: 390, height: 844 },
] as const

// Compte de démonstration (make demo-data), e-mail vérifié.
const DEMO_USER = { email: 'athlete@demo.local', password: 'Demo-Sportif-2026' }

// Références du run, résolues dans le beforeAll (aucun id en dur).
const refs: { athleteId: string; sessionA: string; sessionB: string } = {
  athleteId: '',
  sessionA: '',
  sessionB: '',
}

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
    throw new Error(`f14 : login ${account.email} HTTP ${response.status}`)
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
    // Corps vide : rien à parser.
  }
  return { status: response.status, body: parsed }
}

// --- MOCK(backend-09) — réponses de comparabilité des quatre niveaux que les
// données de démonstration ne couvrent pas (mêmes raisons/caveats que la fixture
// MSW `comparabilityFixture`, features/comparison/fixtures.ts). Les runs et
// détails de séance restent servis par le VRAI backend : on vérifie ainsi
// l'interdiction d'écart chiffré avec des données réelles en arrière-plan.
type MockLevel = 'equivalent' | 'approximate' | 'different' | 'unknown'

const MOCK_LEVELS: Record<MockLevel, { reasons: string[]; caveats: string[] }> = {
  equivalent: {
    reasons: [
      "Setups détaillés alignés : même correspondance muscle/côté, mêmes distances inter-électrodes, même modèle d'appareil.",
    ],
    caveats: [],
  },
  approximate: {
    reasons: ['Au moins un des setups est en mode simple : position et distances non déclarées.'],
    caveats: ['device_model_mismatch'],
  },
  different: {
    reasons: ['Correspondance muscle/côté différente : gastrocnemius (left).'],
    caveats: [],
  },
  unknown: {
    reasons: ['Un des deux setups est absent.'],
    caveats: ['setup_not_declared_a'],
  },
}

function comparabilityMock(level: MockLevel): Record<string, unknown> {
  return {
    sessions: { a: refs.sessionA, b: refs.sessionB },
    setup_comparison: { level, reasons: MOCK_LEVELS[level].reasons },
    calibrations: { a: [], b: [] },
    device_model_match: level !== 'approximate',
    caveats: MOCK_LEVELS[level].caveats,
  }
}

async function mockComparability(page: Page, level: MockLevel): Promise<void> {
  await page.route('**/api/v1/athletes/*/comparability/**', (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify(comparabilityMock(level)),
    }),
  )
}

// --- MOCK(backend-12) — progression sans point (état vide « pas assez de données »).
async function mockProgressEmpty(page: Page): Promise<void> {
  await page.route('**/api/v1/athletes/*/progress/**', (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        metric: 'rms',
        exercise: null,
        period: { start: null, end: null },
        baseline: null,
        points: [],
        caveats: [],
      }),
    }),
  )
}

// --- MOCK(backend-12) — équilibre avec TOUTES les conditions réunies (la démo ne
// produit jamais `comparable: true` : pas de placement détaillé ni de calibration).
async function mockBalanceComparable(page: Page): Promise<void> {
  await page.route('**/api/v1/athletes/*/balance/**', (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        metric: 'rms',
        group: null,
        period: { start: '2026-10-24', end: '2026-11-23' },
        session_count: 5,
        muscles: [
          {
            code: 'gluteus_maximus',
            name: 'Grand fessier',
            group_code: 'glutes',
            group_name: 'Fessiers',
            value: 533.1,
            sides: { left: 511.0, right: 555.2 },
            asymmetry_pct: 8.0,
            session_count: 5,
          },
          {
            code: 'rectus_femoris',
            name: 'Rectus fémoral',
            group_code: 'thigh',
            group_name: 'Cuisse',
            value: 532.6,
            sides: { left: 511.2, right: 554.0 },
            asymmetry_pct: 7.7,
            session_count: 5,
          },
        ],
        conditions: {
          setup_declared: true,
          setup_detailed: true,
          mvc_calibration_applicable: true,
          sides_covered: { left: true, right: true },
        },
        comparable: true,
        caveats: [],
      }),
    }),
  )
}

/** Chargement commun : en-tête de page rendu (timeout allongé — premier chargement
 * sur un serveur Vite frais peut forcer une re-optimisation des dépendances). */
async function gotoComparisons(page: Page, path: string): Promise<void> {
  await page.goto(path)
  await expect(page.getByRole('heading', { level: 1 }).first()).toBeVisible({ timeout: 30_000 })
}

test.describe('F14 : comparaisons (vrai backend)', () => {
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

    // Profil athlète du compte de démonstration (aucun id en dur).
    const athletes = await apiFetch(access, 'GET', '/api/v1/athletes/?page=1&page_size=5')
    expect(athletes.status).toBe(200)
    const athleteRows = (athletes.body.results ?? []) as Array<{ id: string; email: string | null }>
    const own = athleteRows.find((row) => row.email === DEMO_USER.email)
    if (!own) throw new Error('f14 : profil athlète du compte de démonstration introuvable')
    refs.athleteId = own.id

    // Deux séances terminées, les plus récentes (même ordre que le sélecteur).
    const sessions = await apiFetch(
      access,
      'GET',
      '/api/v1/sessions/?page=1&page_size=50&status=completed',
    )
    expect(sessions.status).toBe(200)
    const sessionRows = (sessions.body.results ?? []) as Array<{
      id: string
      started_at: string | null
    }>
    if (sessionRows.length < 2) throw new Error('f14 : moins de deux séances terminées en démo')
    sessionRows.sort((a, b) => (b.started_at ?? '').localeCompare(a.started_at ?? ''))
    refs.sessionA = sessionRows[0].id
    refs.sessionB = sessionRows[1].id

    // État de la démo documenté par cette spec : si ces préconditions changent
    // (nouvelle calibration, setups variés), la spec doit être mise à jour.
    const comp = await apiFetch(
      access,
      'GET',
      `/api/v1/athletes/${refs.athleteId}/comparability/?a=${refs.sessionA}&b=${refs.sessionB}`,
    )
    expect(comp.status).toBe(200)
    const level = (comp.body.setup_comparison as { level?: string } | null)?.level
    expect(level, 'démo : mêmes setups → niveau attendu `identical`').toBe('identical')

    const progress = await apiFetch(
      access,
      'GET',
      `/api/v1/athletes/${refs.athleteId}/progress/?metric=rms`,
    )
    expect(progress.status).toBe(200)
    expect(
      ((progress.body.points ?? []) as unknown[]).length,
      'démo : points de progression attendus',
    ).toBeGreaterThanOrEqual(2)

    const balance = await apiFetch(
      access,
      'GET',
      `/api/v1/athletes/${refs.athleteId}/balance/?metric=rms`,
    )
    expect(balance.status).toBe(200)
    expect(balance.body.comparable, 'démo : période sans calibration → non comparable').toBe(false)

    console.log(
      `[f14] athlète=${refs.athleteId} ` +
        `séances A/B=${refs.sessionA.slice(0, 8)}…/${refs.sessionB.slice(0, 8)}…`,
    )
  })

  // --- Parcours contre le vrai backend -------------------------------------------

  test('comparer : deux séances de démo → « Identique », indicateurs côte à côte', async ({
    page,
  }) => {
    await seedSession(page, DEMO_USER)
    await gotoComparisons(page, '/app/comparisons')

    // Sélecteur A : première option (séance la plus récente).
    const selectA = page.getByRole('combobox', { name: 'Séance A' })
    await expect(selectA).toBeVisible({ timeout: 30_000 })
    await selectA.click()
    await page.getByRole('option').first().click()

    // Sélecteur B : deuxième option (séance différente de A).
    const selectB = page.getByRole('combobox', { name: 'Séance B' })
    await selectB.click()
    await page.getByRole('option').nth(1).click()

    // Choix synchronisé dans l'URL (partageable) — mêmes identifiants que le run.
    await expect(page).toHaveURL(
      new RegExp(`/app/comparisons\\?a=${refs.sessionA}&b=${refs.sessionB}`),
    )

    // Niveau « Identique » + écart chiffré autorisé (runs d'analyse présents).
    await expect(page.getByText('Identique', { exact: true })).toBeVisible({ timeout: 30_000 })
    await expect(page.getByRole('heading', { name: 'Indicateurs côte à côte' })).toBeVisible()
    await expect(page.getByText('Écart (B − A)')).toBeVisible()

    // Réserves systématiques : calibrations absentes sur la démo.
    await expect(page.getByText('Réserves de lecture')).toBeVisible()
    await expect(page.getByText(/Séance A : aucune calibration applicable/)).toBeVisible()

    await expect(page.locator('[data-skeleton]')).toHaveCount(0)
    await harvestRefresh(page, DEMO_USER)
  })

  test('comparer : niveau « Différente » (MOCK) → aucune différence chiffrée', async ({ page }) => {
    await mockComparability(page, 'different')
    await seedSession(page, DEMO_USER)
    await gotoComparisons(page, `/app/comparisons?a=${refs.sessionA}&b=${refs.sessionB}`)

    await expect(page.getByText('Différente', { exact: true })).toBeVisible({ timeout: 30_000 })
    await expect(page.getByRole('heading', { name: 'Comparaison non fiable' })).toBeVisible()
    // Aucune table d'indicateurs, aucun écart chiffré — même si les runs existent.
    await expect(page.getByText('Écart (B − A)')).toHaveCount(0)
    await expect(page.getByRole('heading', { name: 'Indicateurs côte à côte' })).toHaveCount(0)
    // Explication + ce qui permettrait de comparer.
    await expect(page.getByText(/mêmes placements détaillés/)).toBeVisible()

    await harvestRefresh(page, DEMO_USER)
  })

  test('progression : série « Identique » sur la démo, référence affichée', async ({ page }) => {
    await seedSession(page, DEMO_USER)
    await gotoComparisons(page, '/app/comparisons?tab=progress')

    // Points du graphique (tous `identical` sur la démo → cercles pleins).
    await expect(page.locator('.recharts-line-dots circle').first()).toBeVisible({
      timeout: 30_000,
    })
    // Légende des niveaux présents + référence de la période.
    await expect(
      page.getByText('Niveau de comparabilité (par rapport à la référence)'),
    ).toBeVisible()
    await expect(page.getByText(/Référence :/)).toBeVisible()

    await expect(page.locator('[data-skeleton]')).toHaveCount(0)
    await harvestRefresh(page, DEMO_USER)
  })

  test('équilibre : démo non comparable → conditions visibles, aucune conclusion', async ({
    page,
  }) => {
    await seedSession(page, DEMO_USER)
    await gotoComparisons(page, '/app/comparisons?tab=balance')

    await expect(page.getByRole('heading', { name: 'Conditions de mesure' })).toBeVisible({
      timeout: 30_000,
    })
    // Deux conditions réunies (placement déclaré, côtés G et D), deux manquantes.
    await expect(page.getByText('Réuni', { exact: true })).toHaveCount(2)
    await expect(page.getByText('Manquant', { exact: true })).toHaveCount(2)
    // Aucune conclusion : pas de badge d'écart, pas de valeurs par muscle.
    await expect(page.getByRole('heading', { name: 'Pas de conclusion possible' })).toBeVisible()
    await expect(page.getByText(/Écart G\/D/)).toHaveCount(0)
    // Réserves du backend localisées.
    await expect(
      page.getByText('Placement non détaillé : positions et distances non déclarées.'),
    ).toBeVisible()

    await expect(page.locator('[data-skeleton]')).toHaveCount(0)
    await harvestRefresh(page, DEMO_USER)
  })

  // --- Captures d’écran (desktop 1440 px / mobile 390 px, clair et sombre) ------

  type CaptureState = {
    id: string
    path: () => string
    setup?: (page: Page) => Promise<void>
    ready: (page: Page) => Promise<void>
  }

  const comparePath = () => `/app/comparisons?a=${refs.sessionA}&b=${refs.sessionB}`

  // Chaque niveau de comparabilité est capturé (tâche F14) ; les états MOCK sont
  // nommés comme tels dans le fichier — ils ne représentent pas des données réelles.
  const CAPTURE_STATES: CaptureState[] = [
    {
      id: 'compare-identical',
      path: comparePath,
      ready: (page) =>
        expect(page.getByText('Identique', { exact: true })).toBeVisible({ timeout: 30_000 }),
    },
    {
      id: 'compare-mock-equivalent',
      path: comparePath,
      setup: (page) => mockComparability(page, 'equivalent'),
      ready: (page) =>
        expect(page.getByText('Équivalente', { exact: true })).toBeVisible({ timeout: 30_000 }),
    },
    {
      id: 'compare-mock-approximate',
      path: comparePath,
      setup: (page) => mockComparability(page, 'approximate'),
      ready: (page) =>
        expect(page.getByText('Approximative', { exact: true })).toBeVisible({ timeout: 30_000 }),
    },
    {
      id: 'compare-mock-different',
      path: comparePath,
      setup: (page) => mockComparability(page, 'different'),
      ready: (page) =>
        expect(page.getByText('Différente', { exact: true })).toBeVisible({ timeout: 30_000 }),
    },
    {
      id: 'compare-mock-unknown',
      path: comparePath,
      setup: (page) => mockComparability(page, 'unknown'),
      ready: (page) =>
        expect(page.getByText('Inconnue', { exact: true })).toBeVisible({ timeout: 30_000 }),
    },
    {
      id: 'progress-demo',
      path: () => '/app/comparisons?tab=progress',
      ready: (page) =>
        expect(page.locator('.recharts-line-dots circle').first()).toBeVisible({ timeout: 30_000 }),
    },
    {
      id: 'progress-mock-empty',
      path: () => '/app/comparisons?tab=progress',
      setup: (page) => mockProgressEmpty(page),
      ready: (page) => expect(page.getByText('Pas assez de données')).toBeVisible(),
    },
    {
      id: 'balance-not-comparable',
      path: () => '/app/comparisons?tab=balance',
      ready: (page) =>
        expect(page.getByRole('heading', { name: 'Conditions de mesure' })).toBeVisible({
          timeout: 30_000,
        }),
    },
    {
      id: 'balance-mock-comparable',
      path: () => '/app/comparisons?tab=balance',
      setup: (page) => mockBalanceComparable(page),
      // Deux muscles → deux badges d'écart : premier suffisant pour valider l'état.
      ready: (page) =>
        expect(page.getByText(/Écart G\/D/).first()).toBeVisible({ timeout: 30_000 }),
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

    if (state.setup) await state.setup(page)
    await seedSession(page, DEMO_USER)
    await gotoComparisons(page, state.path())
    await state.ready(page)
    await expect(page.locator('[data-skeleton]')).toHaveCount(0)
    // Laisse le graphique terminer son rendu avant la capture.
    await page.waitForTimeout(400)

    mkdirSync(OUT_DIR, { recursive: true })
    const file = join(
      OUT_DIR,
      `f14-app-comparisons-${state.id}-${viewport.name}-${colorScheme}.png`,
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

  test('axe comparer (clair, données réelles)', async ({ page }) => {
    // Navigation complète + analyse axe : au-delà du timeout par défaut.
    test.setTimeout(180_000)
    await page.addInitScript((theme) => window.localStorage.setItem('theme', theme), 'light')
    await page.setViewportSize({ width: 1440, height: 900 })
    await page.emulateMedia({ colorScheme: 'light', reducedMotion: 'reduce' })

    await seedSession(page, DEMO_USER)
    await gotoComparisons(page, comparePath())
    await expect(page.getByRole('heading', { name: 'Indicateurs côte à côte' })).toBeVisible({
      timeout: 30_000,
    })
    const violations = await axeViolations(page, false)
    expect(
      violations.map((v) => `${v.id} (${v.nodes.length})`),
      'axe comparer (clair)',
    ).toEqual([])

    await harvestRefresh(page, DEMO_USER)
  })

  test('axe comparer (sombre, données réelles)', async ({ page }) => {
    test.setTimeout(180_000)
    await page.addInitScript((theme) => window.localStorage.setItem('theme', theme), 'dark')
    await page.setViewportSize({ width: 1440, height: 900 })
    await page.emulateMedia({ colorScheme: 'dark', reducedMotion: 'reduce' })

    await seedSession(page, DEMO_USER)
    await gotoComparisons(page, comparePath())
    await expect(page.getByRole('heading', { name: 'Indicateurs côte à côte' })).toBeVisible({
      timeout: 30_000,
    })
    const violations = await axeViolations(page, true)
    expect(
      violations.map((v) => `${v.id} (${v.nodes.length})`),
      'axe comparer (sombre)',
    ).toEqual([])

    await harvestRefresh(page, DEMO_USER)
  })

  test('axe progression + équilibre (clair)', async ({ page }) => {
    test.setTimeout(180_000)
    await page.addInitScript((theme) => window.localStorage.setItem('theme', theme), 'light')
    await page.setViewportSize({ width: 1440, height: 900 })
    await page.emulateMedia({ colorScheme: 'light', reducedMotion: 'reduce' })

    await seedSession(page, DEMO_USER)
    // Progression : courbe rendue avant analyse.
    await gotoComparisons(page, '/app/comparisons?tab=progress')
    await expect(page.locator('.recharts-line-dots circle').first()).toBeVisible({
      timeout: 30_000,
    })
    let violations = await axeViolations(page, false)
    expect(
      violations.map((v) => `${v.id} (${v.nodes.length})`),
      'axe progression (clair)',
    ).toEqual([])

    // Équilibre : conditions rendues avant analyse.
    await page.goto('/app/comparisons?tab=balance')
    await expect(page.getByRole('heading', { name: 'Conditions de mesure' })).toBeVisible({
      timeout: 30_000,
    })
    violations = await axeViolations(page, false)
    expect(
      violations.map((v) => `${v.id} (${v.nodes.length})`),
      'axe équilibre (clair)',
    ).toEqual([])

    await harvestRefresh(page, DEMO_USER)
  })
})
