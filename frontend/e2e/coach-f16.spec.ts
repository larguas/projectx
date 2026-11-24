import AxeBuilder from '@axe-core/playwright'
import { expect, test, type Page } from '@playwright/test'
import { mkdirSync } from 'node:fs'
import { join } from 'node:path'

// F16 : espace coach — navigation adaptée au rôle, tableau de bord multi-sportifs,
// fiche sportif (vue coach), comparaison sans classement, équipes, guide du module
// PC et raccourcis de rapports, contre le VRAI backend avec le compte de
// démonstration du coach. Captures desktop 1440 px / mobile 390 px, thème clair
// et sombre, fichiers dans `.dev/screenshots/`.
const OUT_DIR = join('.dev', 'screenshots')
const API = 'http://127.0.0.1:8000'

const VIEWPORTS = [
  { name: 'desktop', width: 1440, height: 900 },
  { name: 'mobile', width: 390, height: 844 },
] as const

// Comptes de démonstration (make demo-data), e-mails vérifiés.
const DEMO_ATHLETE = { email: 'athlete@demo.local', password: 'Demo-Sportif-2026' }
const DEMO_COACH = { email: 'coach@demo.local', password: 'Demo-Coach-2026' }

// Libellés d'affichage réels (le backend renseigne `display_name` pour tous les
// profils visibles). Le partage du deuxième sportif n'est jamais révoqué par une
// spec : ancre stable, alors que le cycle F07 révoque/recrée celui du premier
// sportif en cours de run (les fichiers s'exécutent en parallèle).
const ATHLETE_STABLE = 'Lucas Haltérophile'
const TEAM_DEMO = 'Équipe Démo'

type DemoAccount = { email: string; password: string }

// Le login est throttlé (10/min/IP) : un refresh token par compte, mis en cache
// pour la durée du run de fichier (les tests d'un même fichier sont séquentiels)
// et récolté après chaque test (rotation + blacklist côté backend).
const refreshCache: Record<string, string | null> = {
  [DEMO_ATHLETE.email]: null,
  [DEMO_COACH.email]: null,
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
    throw new Error(`seedSession : login ${account.email} HTTP ${response.status}`)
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

// --- Identifiant du sportif stable (API réelle, pas d'UUID en dur) --------------
let stableAthleteId = ''

test.beforeAll(async () => {
  // Refresh → access (rotation : la paire fraîche remplace le jeton mis en cache).
  const refresh = await getRefreshToken(DEMO_COACH)
  const response = await fetch(`${API}/api/v1/auth/refresh/`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ refresh }),
  })
  if (!response.ok) throw new Error(`beforeAll : refresh HTTP ${response.status}`)
  const pair = (await response.json()) as { access: string; refresh: string }
  refreshCache[DEMO_COACH.email] = pair.refresh

  // Partages actifs adressés au coach : on retient le sportif stable.
  const grantsResponse = await fetch(
    `${API}/api/v1/access-grants/?status=active&grantee_type=coach`,
    { headers: { Authorization: `Bearer ${pair.access}` } },
  )
  if (!grantsResponse.ok) throw new Error(`beforeAll : grants HTTP ${grantsResponse.status}`)
  const body = (await grantsResponse.json()) as {
    results: Array<{ athlete_id: string; athlete_display_name: string }>
  }
  const match = body.results.find((grant) => grant.athlete_display_name === ATHLETE_STABLE)
  if (!match) throw new Error(`beforeAll : partage actif « ${ATHLETE_STABLE} » introuvable`)
  stableAthleteId = match.athlete_id
  COACH_PAGES[1].path = `/app/coach/athletes/${stableAthleteId}`
})

// --- Parcours fonctionnels -------------------------------------------------------
test.describe('Espace coach (F16) — parcours contre le vrai backend', () => {
  test('coach : tableau de bord — sportifs autorisés groupés, entrée « Coach » visible', async ({
    page,
  }) => {
    await seedSession(page, DEMO_COACH)
    await page.goto('/app/coach')

    // Garde de rôle : le profil coach est chargé et l'espace s'affiche.
    await expect(page.getByRole('heading', { level: 1 }).first()).toHaveText('Espace coach')
    // Regroupement par type d'accès (les partages démo sont directs).
    await expect(page.getByRole('heading', { name: 'Partages directs' })).toBeVisible()
    // Le sportif stable est listé (le DataTable rend table + cartes : `.first()`).
    await expect(page.getByText(ATHLETE_STABLE).first()).toBeVisible()
    // Colonne d'accès : le partage direct m'adressant est résolu (le backend
    // référence le PROFIL coach dans `grantee_coach_id`, pas l'utilisateur) —
    // avant la correction, cette colonne affichait « — ».
    await expect(page.getByText('Partage direct · Sans expiration').first()).toBeVisible()
    // Navigation adaptée au rôle : l'entrée « Coach » est présente pour ce compte.
    await expect(page.getByRole('link', { name: 'Coach', exact: true })).toBeVisible()

    await harvestRefresh(page, DEMO_COACH)
  })

  test("coach : fiche sportif — bannière « données d'un autre utilisateur » + niveau d'accès", async ({
    page,
  }) => {
    await seedSession(page, DEMO_COACH)
    await page.goto(`/app/coach/athletes/${stableAthleteId}`)

    await expect(
      page.getByText(
        `Vous consultez les données de ${ATHLETE_STABLE} — ce sont celles d’un autre utilisateur.`,
      ),
    ).toBeVisible()
    await expect(page.getByText('Niveau d’accès')).toBeVisible()

    await harvestRefresh(page, DEMO_COACH)
  })

  test('coach : comparaison — chaque sportif dans sa série, pas de classement', async ({
    page,
  }) => {
    await seedSession(page, DEMO_COACH)
    await page.goto('/app/coach/compare')

    // Le sportif stable figure dans la sélection (liste + éventuelle carte).
    await expect(page.getByText(ATHLETE_STABLE).first()).toBeVisible()
    // Règle F14 reprise : aucune comparaison chiffrée entre sportifs.
    await expect(page.getByText('Pas de classement')).toBeVisible()

    await harvestRefresh(page, DEMO_COACH)
  })

  test('coach : équipes — membres et accès de structure', async ({ page }) => {
    await seedSession(page, DEMO_COACH)
    await page.goto('/app/coach/teams')

    await expect(page.getByText(TEAM_DEMO).first()).toBeVisible()
    // Rôles précis : `getByText` ferait un sous-texte insensible à la casse sur
    // la description (« leurs membres et l’accès… »).
    await expect(page.getByRole('heading', { name: 'Membres' })).toBeVisible()
    await expect(page.getByRole('heading', { name: 'Accès de l’équipe' })).toBeVisible()

    await harvestRefresh(page, DEMO_COACH)
  })

  test('coach : module PC — guide pas à pas + téléchargement provisoire désactivé', async ({
    page,
  }) => {
    await seedSession(page, DEMO_COACH)
    await page.goto('/app/coach/module')

    await expect(
      page.getByText('Installez le module PC sur l’ordinateur de la salle (lien ci-dessous).'),
    ).toBeVisible()
    const download = page.getByRole('button', { name: 'Télécharger le module PC' })
    await expect(download).toBeVisible()
    // Packaging P14 absent : le lien est provisoire et le bouton désactivé.
    await expect(download).toBeDisabled()

    await harvestRefresh(page, DEMO_COACH)
  })

  test('coach : rapports — raccourcis vers les vues existantes', async ({ page }) => {
    await seedSession(page, DEMO_COACH)
    await page.goto('/app/reports')

    await expect(page.getByRole('heading', { level: 1 }).first()).toHaveText('Rapports')
    // Deux titres propres à cette page (les autres existent aussi dans la coque).
    await expect(page.getByText('Progression & équilibre')).toBeVisible()
    await expect(page.getByText('Espace coach')).toBeVisible()

    await harvestRefresh(page, DEMO_COACH)
  })

  test("sportif : sans profil coach, /app/coach redirige et l'entrée « Coach » est masquée", async ({
    page,
  }) => {
    await seedSession(page, DEMO_ATHLETE)
    await page.goto('/app/coach')

    // Garde de rôle : 404 stable sur GET /coaches/me/ → redirection vers /app.
    await expect(page).toHaveURL(/\/app$/)
    await expect(page.getByRole('heading', { level: 1 }).first()).toBeVisible()
    // Navigation adaptée au rôle : pas d'entrée « Coach » pour ce compte.
    await expect(page.getByRole('link', { name: 'Coach', exact: true })).toHaveCount(0)

    await harvestRefresh(page, DEMO_ATHLETE)
  })
})

// --- Captures des écrans F16 -----------------------------------------------------
interface CaptureRoute {
  name: string
  path: string
}

// Côté coach : deux sportifs autorisés (partages directs), une équipe, le guide
// du module PC et les raccourcis de rapports. Le chemin de la fiche est renseigné
// dans `beforeAll` (identifiant réel, pas d'UUID en dur).
const COACH_PAGES: readonly CaptureRoute[] = [
  { name: 'coach-dashboard', path: '/app/coach' },
  { name: 'coach-athlete-detail', path: '' },
  { name: 'coach-comparison', path: '/app/coach/compare' },
  { name: 'coach-teams', path: '/app/coach/teams' },
  { name: 'coach-module-pc', path: '/app/coach/module' },
  { name: 'reports-shortcuts', path: '/app/reports' },
]

async function captureRoute(
  page: Page,
  route: CaptureRoute,
  viewport: (typeof VIEWPORTS)[number],
  colorScheme: 'light' | 'dark',
): Promise<void> {
  await page.addInitScript((theme) => window.localStorage.setItem('theme', theme), colorScheme)
  await page.setViewportSize({ width: viewport.width, height: viewport.height })
  await page.emulateMedia({ colorScheme, reducedMotion: 'reduce' })

  await seedSession(page, DEMO_COACH)
  await page.goto(route.path)
  // Chaque écran a un h1 (PageHeader de la coque espace coach ou de la page).
  await expect(page.getByRole('heading', { level: 1 }).first()).toBeVisible()
  // Laisse le contenu se poser : les synthèses/partages par sportif arrivent après
  // le h1. On attend que les squelettes disparaissent (plafond de 8 s : si un
  // squelette persiste légitimement, on capture l'état tel quel).
  await page
    .locator('[data-skeleton]')
    .first()
    .waitFor({ state: 'hidden', timeout: 8_000 })
    .catch(() => undefined)

  mkdirSync(OUT_DIR, { recursive: true })
  const file = join(OUT_DIR, `f16-${route.name}-${viewport.name}-${colorScheme}.png`)
  await page.screenshot({ path: file, fullPage: true })

  await harvestRefresh(page, DEMO_COACH)
}

for (const viewport of VIEWPORTS) {
  for (const colorScheme of ['light', 'dark'] as const) {
    for (const route of COACH_PAGES) {
      test(`capture ${route.name} / ${viewport.name} / ${colorScheme}`, async ({ page }) => {
        await captureRoute(page, route, viewport, colorScheme)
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
  test(`axe espace coach ${colorScheme}`, async ({ page }) => {
    // 6 navigations complètes + analyse axe : au-delà du timeout de 30 s par défaut.
    test.setTimeout(180_000)
    await seedSession(page, DEMO_COACH)

    for (const route of COACH_PAGES) {
      await page.goto(route.path)
      await expect(page.getByRole('heading', { level: 1 }).first()).toBeVisible()
      const violations = await axeViolations(page, colorScheme === 'dark')
      expect(violations, `axe ${route.name} (${colorScheme})`).toEqual([])
    }

    await harvestRefresh(page, DEMO_COACH)
  })
}
