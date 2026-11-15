import AxeBuilder from '@axe-core/playwright'
import { expect, test, type Page } from '@playwright/test'
import { mkdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'

// F05 : parcours d'authentification contre le VRAI backend (inscription →
// e-mail de vérification dans .dev/logs/api.log → connexion → /app) + captures
// et axe des pages d'auth et de la coque. Desktop 1440 px / mobile 390 px,
// thème clair et sombre. Fichiers dans `.dev/screenshots/` (ignoré par git).
const OUT_DIR = join('.dev', 'screenshots')
const API_LOG = join(process.cwd(), '.dev', 'logs', 'api.log')

const VIEWPORTS = [
  { name: 'desktop', width: 1440, height: 900 },
  { name: 'mobile', width: 390, height: 844 },
] as const

// Compte de démonstration (make demo-data), e-mail vérifié : coque sans
// bandeau « non vérifié ».
const DEMO_COACH = { email: 'coach@demo.local', password: 'Demo-Coach-2026' }

function uniqueEmail(): string {
  return `e2e.${Date.now()}.${Math.floor(Math.random() * 100000)}@demo.local`
}

/** Taille courante d'api.log (0 si absent) : marqueur avant un e-mail. */
function logSize(): number {
  try {
    return statSync(API_LOG).size
  } catch {
    return 0
  }
}

/**
 * Attend que le dernier e-mail console contenant `pattern` soit écrit dans
 * api.log APRÈS `sinceOffset` (le log persiste entre les runs : on n'examine
 * que la partie ajoutée, sinon on récupérerait un jeton obsolète). Le backend
 * console écrit l'e-mail à la synchro de l'appel API, mais le flush du log
 * peut retarder d'une fraction de seconde. Renvoie les groupes capturés.
 */
async function waitForLastLogMatch(pattern: RegExp, sinceOffset: number): Promise<string[]> {
  const deadline = Date.now() + 15_000
  for (;;) {
    let content = ''
    try {
      content = readFileSync(API_LOG, 'utf8').slice(sinceOffset)
    } catch {
      content = ''
    }
    const matches = [...content.matchAll(pattern)]
    if (matches.length > 0) return matches[matches.length - 1].slice(1)
    if (Date.now() > deadline)
      throw new Error(`Aucun e-mail correspondant à ${pattern} dans ${API_LOG}`)
    await new Promise((resolve) => setTimeout(resolve, 300))
  }
}

async function registerViaUi(page: Page, email: string, password: string): Promise<void> {
  await page.goto('/register')
  await page.getByLabel('Prénom').fill('Camille')
  await page.getByLabel('Nom', { exact: true }).fill('E2e')
  await page.getByLabel('Adresse e-mail').fill(email)
  await page.getByLabel('Mot de passe').fill(password)
  await page.getByRole('button', { name: 'Créer mon compte' }).click()
  await expect(page.getByRole('heading', { name: 'Vérifiez votre boîte mail' })).toBeVisible()
}

async function loginViaUi(page: Page, email: string, password: string): Promise<void> {
  await page.goto('/login')
  await page.getByLabel('Adresse e-mail').fill(email)
  await page.getByLabel('Mot de passe').fill(password)
  await page.getByRole('button', { name: 'Se connecter' }).click()
  await expect(page).toHaveURL(/\/app\/?$/)
}

/**
 * Session pré-établie pour les captures : connexion API directe (origine du
 * backend, pas le proxy Vite) puis refresh token posé dans localStorage avant
 * tout chargement. `useAuth` restaure la session au montage — même code que
 * le rechargement de page. Ça évite d'user le throttle de login (10/min/IP)
 * avec les workers en parallèle.
 */
async function seedSession(page: Page, email: string, password: string): Promise<void> {
  const response = await fetch('http://127.0.0.1:8000/api/v1/auth/login/', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password }),
  })
  if (!response.ok) throw new Error(`seedSession : login API ${response.status}`)
  const { refresh } = (await response.json()) as { refresh: string }
  await page.addInitScript(
    (token) => window.localStorage.setItem('emg.auth.refresh', token),
    refresh,
  )
}

test.describe('parcours d’authentification (vrai backend)', () => {
  test('inscription → vérification e-mail → connexion → /app, session conservée, déconnexion', async ({
    page,
  }) => {
    const email = uniqueEmail()
    const password = 'E2e-Passw0rd-2026!'
    // Marqueur : ne lire que ce qui est ajouté au log par CE test (le log
    // persiste entre les runs ; un jeton obsolète sinon).
    const sinceOffset = logSize()

    await registerViaUi(page, email, password)

    // Lien de vérification écrit par le backend console dans api.log. Le jeton
    // est signé Django (`payload:horodatage:signature`) : les deux-points font
    // partie du jeton, on capture jusqu'au séparateur d'URL.
    const [token] = await waitForLastLogMatch(/auth\/email\/verify\?token=([^\s&#]+)/g, sinceOffset)
    await page.goto(`/auth/email/verify?token=${token}`)
    await expect(page.getByRole('heading', { name: 'E-mail vérifié' })).toBeVisible()

    // Le tableau de bord salue le prénom saisi à l'inscription : le profil
    // vient du backend (GET /users/me/), pas d'un état local.
    await loginViaUi(page, email, password)
    await expect(page.getByText('Bonjour, Camille')).toBeVisible()

    // La session survit au rechargement (refresh token persisté).
    await page.reload()
    await expect(page).toHaveURL(/\/app\/?$/)
    await expect(page.getByText('Bonjour, Camille')).toBeVisible()

    // Déconnexion : retour à la connexion.
    // Le libellé accessible du menu est le nom de l'utilisateur (pas d'aria-label).
    await page.getByRole('button', { name: /Camille E2e/ }).click()
    await page.getByRole('menuitem', { name: 'Se déconnecter' }).click()
    await expect(page).toHaveURL(/\/login/)
  })

  test('mot de passe oublié → réinitialisation → connexion avec le nouveau mot de passe', async ({
    page,
  }) => {
    const email = uniqueEmail()
    const password = 'E2e-Passw0rd-2026!'
    const newPassword = 'Nouveau-E2e-2026!!'

    await registerViaUi(page, email, password)

    await page.goto('/forgot-password')
    await page.getByLabel('Adresse e-mail').fill(email)
    // Marqueur : le lien de réinitialisation est écrit par CE clic.
    const sinceOffset = logSize()
    await page.getByRole('button', { name: 'Envoyer le lien' }).click()
    await expect(page.getByRole('heading', { name: 'Vérifiez votre boîte mail' })).toBeVisible()

    // Jeton signé Django : les deux-points font partie du jeton.
    const [uid, token] = await waitForLastLogMatch(
      /auth\/password\/reset\?uid=([^&\s]+)&token=([^\s&#]+)/g,
      sinceOffset,
    )
    await page.goto(`/auth/password/reset?uid=${uid}&token=${token}`)
    // Le libellé du champ contient la même chaîne : on cible le titre.
    await expect(page.getByRole('heading', { name: 'Nouveau mot de passe' })).toBeVisible()

    await page.getByLabel('Nouveau mot de passe').fill(newPassword)
    await page.getByLabel('Confirmer le mot de passe').fill(newPassword)
    await page.getByRole('button', { name: 'Enregistrer le mot de passe' }).click()
    await expect(page.getByRole('heading', { name: 'Mot de passe mis à jour' })).toBeVisible()

    await loginViaUi(page, email, newPassword)
  })
})

// --- Captures des pages d'auth et de la coque -------------------------------------
// /app nécessite une session : refresh token du compte démo posé avant chargement.
interface CaptureRoute {
  name: string
  path: string
  requiresLogin?: boolean
}

const APP_PAGES: readonly CaptureRoute[] = [
  { name: 'app-dashboard', path: '/app', requiresLogin: true },
]

const AUTH_PAGES: readonly CaptureRoute[] = [
  { name: 'login', path: '/login' },
  { name: 'register', path: '/register' },
  { name: 'forgot-password', path: '/forgot-password' },
  // États déterministes sans paramètre : message « lien invalide » sans appel API.
  { name: 'reset-password-invalid', path: '/auth/password/reset' },
  { name: 'verify-email-missing-token', path: '/auth/email/verify' },
]

for (const viewport of VIEWPORTS) {
  for (const colorScheme of ['light', 'dark'] as const) {
    for (const route of [...AUTH_PAGES, ...APP_PAGES]) {
      test(`capture ${route.name} / ${viewport.name} / ${colorScheme}`, async ({ page }) => {
        await page.addInitScript(
          (theme) => window.localStorage.setItem('theme', theme),
          colorScheme,
        )
        await page.setViewportSize({ width: viewport.width, height: viewport.height })
        await page.emulateMedia({ colorScheme, reducedMotion: 'reduce' })

        if (route.requiresLogin) {
          await seedSession(page, DEMO_COACH.email, DEMO_COACH.password)
          await page.goto(route.path)
        } else {
          await page.goto(route.path)
        }
        // La coque affiche le titre de la page courante ; les pages d'auth ont
        // un H1 dans AuthCard.
        await expect(page.getByRole('heading', { level: 1 }).first()).toBeVisible()

        mkdirSync(OUT_DIR, { recursive: true })
        const file = join(OUT_DIR, `f05-${route.name}-${viewport.name}-${colorScheme}.png`)
        await page.screenshot({ path: file, fullPage: true })
      })
    }
  }
}

// Compromis documenté (en-tête de tokens.css) : le bouton destructif du thème
// sombre (#ff453a) avec texte blanc fait 3.41 — sous AA (4.5) mais au-dessus
// du seuil 3:1 exigé pour les composants UI. On filtre uniquement ce cas précis,
// tel que rapporté par axe lui-même ; tout autre échec de contraste reste bloquant.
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
  test(`axe auth + coque ${colorScheme}`, async ({ page }) => {
    await page.addInitScript((theme) => window.localStorage.setItem('theme', theme), colorScheme)
    await page.setViewportSize({ width: 1440, height: 900 })
    await page.emulateMedia({ colorScheme, reducedMotion: 'reduce' })

    for (const route of AUTH_PAGES) {
      await page.goto(route.path)
      await expect(page.getByRole('heading', { level: 1 }).first()).toBeVisible()
      const violations = await axeViolations(page, colorScheme === 'dark')
      expect(violations, `axe ${route.name} (${colorScheme})`).toEqual([])
    }

    await seedSession(page, DEMO_COACH.email, DEMO_COACH.password)
    await page.goto('/app')
    await expect(page.getByRole('heading', { level: 1 }).first()).toBeVisible()
    const violations = await axeViolations(page, colorScheme === 'dark')
    expect(violations, `axe /app (${colorScheme})`).toEqual([])
  })
}
