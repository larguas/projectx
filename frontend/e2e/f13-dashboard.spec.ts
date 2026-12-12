import AxeBuilder from '@axe-core/playwright'
import { expect, test, type Page } from '@playwright/test'
import { mkdirSync } from 'node:fs'
import { join } from 'node:path'

// F13 : tableau de bord contre le VRAI backend. Deux états contrastés (cf. brief) :
// - utilisateur de démonstration (athlete@demo.local, `make demo-data`) :
//   cartes agrégées, tendance avec réserves du backend, clic sur une séance ;
// - nouvel utilisateur créé à chaque run (`POST /auth/register/`) : onboarding
//   dérivé de l'état réel (aucun profil, aucun capteur, aucune séance).
//
// `register` renvoie désormais la paire de jetons (201 + profil + access/refresh),
// mais ce flux obtient le refresh par un login classique juste après : l'auto-connexion
// à l'inscription reste un choix ouvert (hors périmètre de F13).
const OUT_DIR = join('.dev', 'screenshots')
const API = 'http://127.0.0.1:8000'

const VIEWPORTS = [
  { name: 'desktop', width: 1440, height: 900 },
  { name: 'mobile', width: 390, height: 844 },
] as const

// Compte de démonstration (make demo-data), e-mail vérifié.
const DEMO_USER = { email: 'athlete@demo.local', password: 'Demo-Sportif-2026' }

// Compte neuf créé dans le beforeAll (e-mail unique par run, mot de passe ≥ 10).
const FRESH_USER = {
  email: `e2e.f13.${Date.now()}@example.com`,
  password: 'F13-E2E-Pass-2026',
}

// Références du run, résolues dans le beforeAll (aucun id en dur).
const refs: { sessionCount: number; freshRegistered: boolean } = {
  sessionCount: 0,
  freshRegistered: false,
}

// Le login est throttlé : un refresh token par compte, mis en cache pour la durée
// du run de fichier (tests séquentiels) et récolté après chaque test (rotation +
// blacklist côté backend).
const refreshCache: Record<string, string | null> = {
  [DEMO_USER.email]: null,
  [FRESH_USER.email]: null,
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
    throw new Error(`f13 : login ${account.email} HTTP ${response.status}`)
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

/** Chargement commun : en-tête de page rendu et squelettes disparus. */
async function gotoDashboard(page: Page): Promise<void> {
  await page.goto('/app')
  // Modale de consentement (compte neuf — convention F07/F08/F20) : la porte la
  // bloque tant qu'elle n'est pas fermée (« Plus tard », sans enregistrement).
  // On attend l'apparition de l'un ou l'autre — la modale (puis on la ferme) ou
  // le h1 ; un compte consentant ne voit jamais la modale. Les deux promesses
  // sont capturées : celle qui perd après la course ne rejette jamais.
  const modal = page.getByRole('dialog').first()
  const heading = page.getByRole('heading', { level: 1 }).first()
  await Promise.race([
    modal.waitFor({ state: 'visible', timeout: 30_000 }).catch(() => null),
    heading.waitFor({ state: 'visible', timeout: 30_000 }).catch(() => null),
  ])
  if (await modal.isVisible()) {
    await modal.getByRole('button', { name: 'Plus tard' }).click()
    await expect(modal).toBeHidden()
  }
  // Timeout allongé : au premier chargement sur un serveur Vite frais, l'optimisation
  // dépendance (Recharts) force un rechargement complet en cours de navigation.
  await expect(heading).toBeVisible({ timeout: 30_000 })
  await expect(page.locator('[data-skeleton]')).toHaveCount(0, { timeout: 30_000 })
}

test.describe('F13 : tableau de bord (vrai backend)', () => {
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

    // Volume de séances du compte de démonstration (aucun id en dur).
    const page1 = await apiFetch(access, 'GET', '/api/v1/sessions/?page=1&page_size=1')
    expect(page1.status).toBe(200)
    refs.sessionCount = Number(page1.body.count ?? 0)

    // Compte neuf (e-mail unique) : l'inscription ne renvoie pas de jeton, le login
    // suivant fournit le refresh token.
    const register = await apiFetch('unused', 'POST', '/api/v1/auth/register/', {
      email: FRESH_USER.email,
      password: FRESH_USER.password,
      first_name: 'Nouveau',
      last_name: 'Utilisateur',
    })
    refs.freshRegistered = register.status === 201
    console.log(
      `[f13] séances démo=${refs.sessionCount} compte neuf=${FRESH_USER.email} ` +
        `(inscription HTTP ${register.status})`,
    )
  })

  test('utilisateur de démonstration : salutation, cartes, tendance et clic sur une séance', async ({
    page,
  }) => {
    expect(refs.sessionCount).toBeGreaterThan(0)
    await seedSession(page, DEMO_USER)
    await gotoDashboard(page)

    // Salutation issue du profil de session (prénom « Awa » posé par le seed).
    await expect(page.getByText('Bonjour, Awa')).toBeVisible()

    // Cartes agrégées (libellés).
    for (const label of [
      'Séances · 7 derniers jours',
      'Séances · 30 derniers jours',
      'Durée cumulée',
      'Dernière séance',
    ]) {
      await expect(page.getByText(label)).toBeVisible()
    }
    // Carte « Poids » (F22) : profil propio → libellé, dernière pesée et courbe.
    // « Poids » matche aussi l'entrée de navigation : on cible le libellé de carte
    // (un <p>), pas le lien.
    await expect(page.locator('p', { hasText: /^Poids$/ })).toBeVisible()
    await expect(page.getByText(/Dernière pesée :/)).toBeVisible()
    // « À examiner » : le compte de démonstration porte des avertissements backend —
    // la section d'alerte est rendue (le libellé de carte porte le même texte).
    await expect(page.getByRole('heading', { name: 'À examiner' })).toBeVisible()
    await expect(page.getByRole('heading', { name: 'Tendance' })).toBeVisible()
    await expect(page.getByRole('combobox', { name: 'Indicateur' })).toBeVisible()

    // Heatmap annuelle (façon openGym « stats ») : titre + échelle des niveaux,
    // grille rendue (le compte de démonstration a des séances sur l'année).
    await expect(page.getByRole('heading', { name: 'Activité annuelle' })).toBeVisible()
    await expect(page.getByText('Moins', { exact: true })).toBeVisible()
    await expect(page.getByText('Plus', { exact: true })).toBeVisible()

    // Dernières séances : clic sur un lien de détail → navigation.
    const sessionLink = page.locator('a[href*="/app/sessions/"]').first()
    await expect(sessionLink).toBeVisible()
    const href = (await sessionLink.getAttribute('href')) ?? ''
    expect(href, 'lien de séance sans identifiant').toMatch(/^\/app\/sessions\/.+/)
    await sessionLink.click()
    await page.waitForURL((url) => url.pathname === href, { timeout: 30_000 })
    // La page de détail est chargée (titre rendu).
    await expect(page.getByRole('heading', { level: 1 }).first()).toBeVisible({ timeout: 30_000 })

    await harvestRefresh(page, DEMO_USER)
  })

  test('nouvel utilisateur : onboarding dérivé de l’état réel, états vides soignés', async ({
    page,
  }) => {
    expect(refs.freshRegistered).toBe(true)
    await seedSession(page, FRESH_USER)
    await gotoDashboard(page)

    // Checklist complète : aucun profil, capteur, module ni séance → quatre étapes.
    // `exact: true` : sans cela, « Tout voir » (header des dernières séances) matche aussi.
    await expect(page.getByRole('heading', { name: 'Pour commencer' })).toBeVisible()
    const voirLinks = page.getByRole('link', { name: 'Voir', exact: true })
    await expect(voirLinks).toHaveCount(4)

    // États vides (pas de squelettes infinis : la requête est désactivée, pas en attente).
    await expect(page.getByText('Pas encore de tendance')).toBeVisible()
    await expect(page.getByText('Aucune séance pour le moment')).toBeVisible()
    // Heatmap annuelle : état vide soigné (aucune séance sur l'année).
    await expect(page.getByText('Pas encore d’activité annuelle')).toBeVisible()

    await harvestRefresh(page, FRESH_USER)
  })

  // --- Captures d’écran (desktop 1440 px / mobile 390 px, clair et sombre) ------

  async function captureDashboard(
    page: Page,
    viewport: (typeof VIEWPORTS)[number],
    colorScheme: 'light' | 'dark',
    account: { email: string; password: string },
    stateName: string,
  ): Promise<void> {
    await page.addInitScript((theme) => window.localStorage.setItem('theme', theme), colorScheme)
    await page.setViewportSize({ width: viewport.width, height: viewport.height })
    await page.emulateMedia({ colorScheme, reducedMotion: 'reduce' })

    await seedSession(page, account)
    await gotoDashboard(page)
    // Laisse le graphique Recharts terminer son animation d'entrée (non liée à
    // prefers-reduced-motion) avant la capture.
    await page.waitForTimeout(500)

    mkdirSync(OUT_DIR, { recursive: true })
    const file = join(OUT_DIR, `f13-app-dashboard-${stateName}-${viewport.name}-${colorScheme}.png`)
    await page.screenshot({ path: file, fullPage: true })

    await harvestRefresh(page, account)
  }

  for (const viewport of VIEWPORTS) {
    for (const colorScheme of ['light', 'dark'] as const) {
      test(`capture tableau de bord / démo / ${viewport.name} / ${colorScheme}`, async ({
        page,
      }) => {
        await captureDashboard(page, viewport, colorScheme, DEMO_USER, 'demo')
      })

      test(`capture tableau de bord / nouvel utilisateur / ${viewport.name} / ${colorScheme}`, async ({
        page,
      }) => {
        await captureDashboard(page, viewport, colorScheme, FRESH_USER, 'new-user')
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
    test(`axe tableau de bord ${colorScheme}`, async ({ page }) => {
      // Navigation complète + analyse axe : au-delà du timeout par défaut.
      test.setTimeout(180_000)
      await page.addInitScript((theme) => window.localStorage.setItem('theme', theme), colorScheme)
      await page.setViewportSize({ width: 1440, height: 900 })
      await page.emulateMedia({ colorScheme, reducedMotion: 'reduce' })

      await seedSession(page, DEMO_USER)
      await gotoDashboard(page)
      const violations = await axeViolations(page, colorScheme === 'dark')
      expect(
        violations.map((v) => `${v.id} (${v.nodes.length})`),
        `axe tableau de bord (${colorScheme})`,
      ).toEqual([])

      await harvestRefresh(page, DEMO_USER)
    })
  }
})
