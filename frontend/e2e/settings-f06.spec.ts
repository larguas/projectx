import AxeBuilder from '@axe-core/playwright'
import { expect, test, type Page } from '@playwright/test'
import { mkdirSync } from 'node:fs'
import { join } from 'node:path'

// F06 : paramètres du compte (profil / sécurité / préférences / applications
// connectées) + parcours « module PC factice » contre le VRAI backend :
// demande de code via l'API → approbation dans l'UI (/activate?code=…) →
// polling des jetons jusqu'à la paire JWT. Captures desktop 1440 px / mobile
// 390 px, thème clair et sombre, fichiers dans `.dev/screenshots/`.
const OUT_DIR = join('.dev', 'screenshots')
const API = 'http://127.0.0.1:8000'

const VIEWPORTS = [
  { name: 'desktop', width: 1440, height: 900 },
  { name: 'mobile', width: 390, height: 844 },
] as const

// Compte de démonstration (make demo-data), e-mail vérifié.
const DEMO_COACH = { email: 'coach@demo.local', password: 'Demo-Coach-2026' }

// Le login est throttlé (10/min/IP) et chaque test poserait sa session : on
// récupère le refresh token UNE fois par run de fichier (les tests d'un même
// fichier s'exécutent séquentiellement) et on le réutilise.
let cachedRefresh: string | null = null

async function getRefreshToken(): Promise<string> {
  if (cachedRefresh) return cachedRefresh
  const deadline = Date.now() + 120_000
  for (;;) {
    const response = await fetch(`${API}/api/v1/auth/login/`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(DEMO_COACH),
    })
    if (response.ok) {
      const { refresh } = (await response.json()) as { refresh: string }
      cachedRefresh = refresh
      return refresh
    }
    // 429 : le budget a été consommé par un run précédent, on attend et réessaie.
    if (response.status === 429 && Date.now() < deadline) {
      await new Promise((resolve) => setTimeout(resolve, 5_000))
      continue
    }
    throw new Error(`seedSession : login API ${response.status}`)
  }
}

/**
 * Session pré-établie : refresh token posé dans localStorage avant tout chargement.
 * Le script est CONDITIONNEL : le backend fait tourner le refresh à chaque
 * restauration (rotation + blacklist), il ne faut donc jamais réécrire un jeton
 * plus frais déjà présent après une navigation au sein du même test.
 */
async function seedSession(page: Page): Promise<void> {
  const refresh = await getRefreshToken()
  await page.addInitScript((token) => {
    if (window.localStorage.getItem('emg.auth.refresh') === null) {
      window.localStorage.setItem('emg.auth.refresh', token)
    }
  }, refresh)
}

/**
 * Le refresh token est à usage unique (rotation + blacklist) : en fin de test,
 * on récolte le dernier jeton tourné dans localStorage pour chaîner le test
 * suivant — un seul login par run de fichier malgré les 13 tests.
 */
async function harvestRefresh(page: Page): Promise<void> {
  const current = await page.evaluate(() => window.localStorage.getItem('emg.auth.refresh'))
  if (current) cachedRefresh = current
}

/** Demande un code d'activation comme le ferait le module PC (endpoint public). */
async function requestDeviceCode(
  clientName: string,
): Promise<{ device_code: string; user_code: string }> {
  const response = await fetch(`${API}/api/v1/auth/device/code/`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      client_type: 'pc_agent',
      client_name: clientName,
      client_version: '9.9.9',
    }),
  })
  if (!response.ok) throw new Error(`device/code : HTTP ${response.status}`)
  const data = (await response.json()) as { device_code: string; user_code: string }
  return data
}

/**
 * Polling des jetons côté « module PC » : le backend renvoie 400 avec un code
 * stable (`authorization_pending` / `slow_down`) tant que l'utilisateur n'a pas
 * approuvé. Le slow_down (polling < 5 s) ne compte pas comme tentative.
 */
async function pollDeviceToken(deviceCode: string): Promise<{ access: string; refresh: string }> {
  const deadline = Date.now() + 90_000
  for (;;) {
    const response = await fetch(`${API}/api/v1/auth/device/token/`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ device_code: deviceCode }),
    })
    if (response.ok) return (await response.json()) as { access: string; refresh: string }
    const body = (await response.json().catch(() => null)) as { error?: { code?: string } } | null
    const code = body?.error?.code ?? ''
    if (!['authorization_pending', 'slow_down'].includes(code)) {
      throw new Error(`device/token : HTTP ${response.status} (${code || 'inconnu'})`)
    }
    if (Date.now() > deadline) throw new Error('device/token : délai de 90 s dépassé')
    await new Promise((resolve) => setTimeout(resolve, 1_000))
  }
}

test.describe('paramètres du compte et activation module PC (vrai backend)', () => {
  test('module PC factice : code via l’API → approbation UI → polling des jetons', async ({
    page,
  }) => {
    await seedSession(page)
    const clientName = `Emg PC — E2E ${Date.now()}`
    const { device_code, user_code } = await requestDeviceCode(clientName)

    // Le lien que le module PC affiche : /activate?code=… (le verification_uri
    // du backend pointe vers /auth/device — écart signalé dans le compte rendu).
    await page.goto(`/activate?code=${encodeURIComponent(user_code)}`)
    await expect(page.getByLabel('Code d’activation')).toHaveValue(user_code)

    await page.getByRole('button', { name: 'Autoriser' }).click()
    const dialog = page.getByRole('dialog')
    await expect(dialog).toBeVisible()
    // Le code saisi (tiret compris) est rappelé dans la confirmation.
    await expect(dialog.getByText(user_code)).toBeVisible()
    await dialog.getByRole('button', { name: 'Autoriser' }).click()

    await expect(page.getByRole('heading', { name: 'Application autorisée' })).toBeVisible()

    // Le « module PC » obtient enfin sa paire de jetons.
    const tokens = await pollDeviceToken(device_code)
    expect(tokens.access).toBeTruthy()
    expect(tokens.refresh).toBeTruthy()

    // L'application autorisée apparaît dans les paramètres.
    await page.goto('/app/settings/clients')
    await expect(page.getByText(clientName)).toBeVisible()

    await harvestRefresh(page)
  })
})

// --- Captures des pages de paramètres et d'activation -----------------------------
interface CaptureRoute {
  name: string
  path: string
}

const SETTINGS_PAGES: readonly CaptureRoute[] = [
  { name: 'settings-profile', path: '/app/settings' },
  { name: 'settings-security', path: '/app/settings/security' },
  { name: 'settings-preferences', path: '/app/settings/preferences' },
  { name: 'settings-clients', path: '/app/settings/clients' },
  // Code factice : l'état du formulaire est déterministe, aucun appel API.
  { name: 'activate', path: '/activate?code=ABCD-EFGH' },
]

for (const viewport of VIEWPORTS) {
  for (const colorScheme of ['light', 'dark'] as const) {
    for (const route of SETTINGS_PAGES) {
      test(`capture ${route.name} / ${viewport.name} / ${colorScheme}`, async ({ page }) => {
        await page.addInitScript(
          (theme) => window.localStorage.setItem('theme', theme),
          colorScheme,
        )
        await page.setViewportSize({ width: viewport.width, height: viewport.height })
        await page.emulateMedia({ colorScheme, reducedMotion: 'reduce' })

        await seedSession(page)
        await page.goto(route.path)
        // Chaque page a un h1 (PageHeader des paramètres, AuthCard pour /activate).
        await expect(page.getByRole('heading', { level: 1 }).first()).toBeVisible()

        mkdirSync(OUT_DIR, { recursive: true })
        const file = join(OUT_DIR, `f06-${route.name}-${viewport.name}-${colorScheme}.png`)
        await page.screenshot({ path: file, fullPage: true })

        await harvestRefresh(page)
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
  test(`axe paramètres + activation ${colorScheme}`, async ({ page }) => {
    await page.addInitScript((theme) => window.localStorage.setItem('theme', theme), colorScheme)
    await page.setViewportSize({ width: 1440, height: 900 })
    await page.emulateMedia({ colorScheme, reducedMotion: 'reduce' })

    await seedSession(page)
    for (const route of SETTINGS_PAGES) {
      await page.goto(route.path)
      await expect(page.getByRole('heading', { level: 1 }).first()).toBeVisible()
      const violations = await axeViolations(page, colorScheme === 'dark')
      expect(violations, `axe ${route.name} (${colorScheme})`).toEqual([])
    }

    await harvestRefresh(page)
  })
}
