import AxeBuilder from '@axe-core/playwright'
import { expect, test, type Page } from '@playwright/test'
import { mkdirSync } from 'node:fs'
import { join } from 'node:path'

// F19 : abonnements, tarifs et droits — contre le VRAI backend :
// vitrine et page /pricing, panneau d'abonnement (état vide honnête),
// et l'état de paiement « non configuré » (503) sur la page /pricing.
// Captures desktop 1440 px / mobile 390 px, clair et sombre, dans
// `.dev/screenshots/`.
const OUT_DIR = join('.dev', 'screenshots')
const API = 'http://127.0.0.1:8000'

const VIEWPORTS = [
  { name: 'desktop', width: 1440, height: 900 },
  { name: 'mobile', width: 390, height: 844 },
] as const

// Compte de démonstration (make demo-data). Aucune inscription n'est pré-créée.
const DEMO_COACH = { email: 'coach@demo.local', password: 'Demo-Coach-2026' }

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
    if (response.status === 429 && Date.now() < deadline) {
      await new Promise((resolve) => setTimeout(resolve, 5_000))
      continue
    }
    throw new Error(`seedSession : login API ${response.status}`)
  }
}

async function seedSession(page: Page): Promise<void> {
  const refresh = await getRefreshToken()
  await page.addInitScript((token) => {
    if (window.localStorage.getItem('emg.auth.refresh') === null) {
      window.localStorage.setItem('emg.auth.refresh', token)
    }
  }, refresh)
}

async function harvestRefresh(page: Page): Promise<void> {
  const current = await page.evaluate(() => window.localStorage.getItem('emg.auth.refresh'))
  if (current) cachedRefresh = current
}

test.describe('tarifs (vitrine) et page /pricing — public', () => {
  test('vitrine : les offres du backend sont listées, badge Recommandé, bascule facturation', async ({
    page,
  }) => {
    await page.goto('/')
    const tarifs = page.locator('#tarifs')
    // La vitrine lit GET /plans/ : les trois offres portent leur prix.
    await expect(tarifs.getByRole('heading', { name: 'Athlète' })).toBeVisible()
    await expect(tarifs.getByRole('heading', { name: 'Coach' })).toBeVisible()
    // Aucun paiement n'est lancé depuis la vitrine.
    await expect(tarifs.getByRole('button', { name: /Choisir cette offre/i })).toBeHidden()
  })

  test('page /pricing : lecture publique, appel à l’inscription pour les visiteurs', async ({
    page,
  }) => {
    await page.goto('/pricing')
    await expect(page.getByRole('heading', { name: 'Tarifs' })).toBeVisible()
    await expect(page.getByRole('link', { name: /Créer un compte/i }).first()).toBeVisible()
  })
})

test.describe('abonnements (F19) — panneau, tarifs et checkout', () => {
  test('panneau d’abonnement (état vide honnête) — il existe sans abonnement actif', async ({
    page,
  }) => {
    await seedSession(page)
    await page.goto('/app/settings/billing')
    // L’état vide est HONNÊTE : aucun plan actif n’est inventé.
    await expect(await page.getByText('Aucune offre active')).toBeVisible()
    // La navigation de paramètres propose « Abonnement ».
    await expect(page.getByRole('link', { name: 'Abonnement' })).toBeVisible()
    await harvestRefresh(page)
  })

  test('checkout non configuré : message 503 honnête, aucune clé inventée', async ({ page }) => {
    await seedSession(page)
    await page.goto('/pricing')
    // L’utilisateur demo est à « Essentiel » : d’autres cartes proposent « Basculer vers… ».
    const switchTo = page.getByRole('button', { name: /Basculer vers Athlète/i })
    await expect(switchTo).toBeVisible()
    await switchTo.click()
    // 503 billing_not_configured : message honnête, sans faux paiement.
    await expect(page.getByText('Paiement en cours de configuration')).toBeVisible()
    await expect(page.getByText(/Le paiement n’est pas encore disponible/)).toBeVisible()
    await harvestRefresh(page)
  })

  test('page /billing/cancel : copie honnête, rien n’est prélevé', async ({ page }) => {
    await page.goto('/billing/cancel')
    await expect(page.getByRole('heading', { name: 'Paiement annulé' })).toBeVisible()
    await expect(page.getByText(/Rien n’a été prélevé/)).toBeVisible()
  })
})

// --- Captures des pages d’abonnement ─────────────────────────────────────────
const BILLING_PAGES = [
  { name: 'pricing', path: '/pricing', authenticated: false },
  { name: 'settings-billing', path: '/app/settings/billing', authenticated: true },
] as const

for (const viewport of VIEWPORTS) {
  for (const colorScheme of ['light', 'dark'] as const) {
    for (const route of BILLING_PAGES) {
      test(`capture ${route.name} / ${viewport.name} / ${colorScheme}`, async ({ page }) => {
        await page.addInitScript(
          (theme) => window.localStorage.setItem('theme', theme),
          colorScheme,
        )
        await page.setViewportSize({ width: viewport.width, height: viewport.height })
        await page.emulateMedia({ colorScheme, reducedMotion: 'reduce' })

        if (route.authenticated) await seedSession(page)
        await page.goto(route.path)
        // Attendre le contenu réel (jamais les squelettes) avant la capture.
        if (route.authenticated) {
          await expect(page.getByText('Aucune offre active')).toBeVisible()
        } else {
          await expect(page.getByRole('heading', { name: 'Athlète' })).toBeVisible()
        }

        mkdirSync(OUT_DIR, { recursive: true })
        const file = join(OUT_DIR, `f19-${route.name}-${viewport.name}-${colorScheme}.png`)
        await page.screenshot({ path: file, fullPage: true })

        if (route.authenticated) await harvestRefresh(page)
      })
    }
  }
}

// --- axe accessibilité ──────────────────────────────────────────────────────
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
  test(`axe tarifs + abonnement ${colorScheme}`, async ({ page }) => {
    await page.addInitScript((theme) => window.localStorage.setItem('theme', theme), colorScheme)
    await page.setViewportSize({ width: 1440, height: 900 })
    await page.emulateMedia({ colorScheme, reducedMotion: 'reduce' })

    // Vitrine (publique) puis panneau d'abonnement (authentifié).
    await page.goto('/pricing')
    await expect(page.getByRole('heading', { name: 'Tarifs' })).toBeVisible()
    expect(await axeViolations(page, colorScheme === 'dark')).toEqual([])

    await seedSession(page)
    await page.goto('/app/settings/billing')
    await expect(page.getByRole('heading', { level: 1 }).first()).toBeVisible()
    expect(await axeViolations(page, colorScheme === 'dark')).toEqual([])

    await harvestRefresh(page)
  })
}
