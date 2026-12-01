import AxeBuilder from '@axe-core/playwright'
import { expect, test, type Page } from '@playwright/test'
import { mkdirSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

// F20 : confidentialité (partages, historique d'accès, export, suppression,
// consentements) — parcours complet contre le VRAI backend, comptes de
// démonstration (make demo-data) : acceptation des consentements → révocation
// du partage démo via la synthèse « Qui peut voir mes données » → recréation du
// partage → entrée `access_grant.created` et `access_grant.revoked`
// constatées dans l'historique → acceptation par le coach (état restauré).
// Captures desktop 1440 px / mobile 390 px, thème clair et sombre, fichiers
// dans `.dev/screenshots/`. Le compte démo n'est JAMAIS supprimé (la
// suppression est couverte par les tests unitaires, jamais en E2E).
const OUT_DIR = join('.dev', 'screenshots')
const API = 'http://127.0.0.1:8000'

const VIEWPORTS = [
  { name: 'desktop', width: 1440, height: 900 },
  { name: 'mobile', width: 390, height: 844 },
] as const

// Comptes de démonstration (make demo-data), e-mails vérifiés.
const DEMO_ATHLETE = { email: 'athlete@demo.local', password: 'Demo-Sportif-2026' }
const DEMO_COACH = { email: 'coach@demo.local', password: 'Demo-Coach-2026' }
const COACH_ORGANIZATION = 'Cabinet Démo EMG'

type DemoAccount = { email: string; password: string }

// Le login est throttlé (10/min/IP) : un refresh token par compte, mis en cache
// pour la durée du run de fichier (les tests d'un même fichier s'exécutent
// séquentiellement) et récolté après chaque test (rotation + blacklist côté
// backend).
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
async function seedSession(page: Page, account: DemoAccount = DEMO_ATHLETE): Promise<void> {
  const refresh = await getRefreshToken(account)
  await page.addInitScript((token) => {
    if (window.localStorage.getItem('emg.auth.refresh') === null) {
      window.localStorage.setItem('emg.auth.refresh', token)
    }
  }, refresh)
}

/**
 * Ferme la modale de consentement si elle apparaît (compte non consentant —
 * premier run). Fermeture sans enregistrement : les tests s'exécutent sur le
 * compte démo réel et ce parcours ne couvre pas les consentements du coach.
 * La modale n'apparaît pas synchrone avec la navigation : on attend son
 * montage plutôt que de faire confiance à un premier `isVisible()`.
 */
async function dismissConsentModal(page: Page): Promise<void> {
  const modal = page.getByRole('dialog').first()
  try {
    await expect(modal).toBeVisible({ timeout: 2_000 })
  } catch {
    // Aucune modale : tout est accepté.
    return
  }
  await modal.getByRole('button', { name: 'Plus tard' }).click()
  await expect(modal).toBeHidden()
}

/** En fin de test : récolte le dernier jeton tourné pour chaîner le test suivant. */
async function harvestRefresh(page: Page, account: DemoAccount = DEMO_ATHLETE): Promise<void> {
  const current = await page.evaluate(() => window.localStorage.getItem('emg.auth.refresh'))
  if (current) refreshCache[account.email] = current
}

// --- Parcours F20 (vrai backend, état restauré en fin de cycle) ----------------
test('parcours F20 : consentements → partage → historique → révocation (vrai backend)', async ({
  page,
}) => {
  // 5 navigations + 2 comptes : bien au-delà du timeout de test de 30 s du fichier.
  test.setTimeout(240_000)
  await seedSession(page, DEMO_ATHLETE)

  // 1) Modale de consentement visible au premier run (la version courante n'est
  // pas encore enregistrée pour le compte démo) : « Accepter l'ensemble »
  // enregistre réellement les versions courantes. Sur les runs suivants, la
  // version est déjà acceptée côté backend et la modale n'apparaît pas.
  await page.goto('/app/privacy')
  const modal = page.getByRole('dialog')
  try {
    // Attente réelle : la version n'est pas encore enregistrée au premier run.
    await expect(modal).toBeVisible({ timeout: 10_000 })
  } catch {
    // Version déjà acceptée côté backend : aucune modale n'apparaît.
  }
  if (await modal.isVisible()) {
    await modal.getByRole('button', { name: 'Accepter l’ensemble' }).click()
    await expect(modal).toBeHidden()
  }
  await expect(page.getByRole('heading', { name: 'Confidentialité' })).toBeVisible()

  // 2) Révocation du partage démo ACTIF via la synthèse « Qui peut voir mes
  // données » (bouton « Révoquer » + confirmation). L'effet est immédiat.
  await page.goto('/app/privacy')
  const activeRow = page.getByRole('row').filter({ hasText: 'Actif' }).first()
  await expect(activeRow).toBeVisible()
  await expect(activeRow).toContainText(COACH_ORGANIZATION)
  await activeRow.getByRole('button', { name: 'Révoquer' }).click()
  const revokeDialog = page.getByRole('dialog')
  await expect(revokeDialog.getByRole('heading', { name: 'Révoquer ce partage ?' })).toBeVisible()
  await revokeDialog.getByRole('button', { name: 'Révoquer le partage' }).click()
  await expect(page.getByRole('row').filter({ hasText: 'Actif' })).toHaveCount(0)

  // 3) Nouveau partage via la section Mes autorisations (autorisé une fois le partage
  // précédent révoqué) : il atteint « En attente ».
  await page.goto('/app/account/sharing')
  await page.getByRole('button', { name: 'Nouveau partage' }).click()
  const grantDialog = page.getByRole('dialog')
  const search = grantDialog.getByLabel('Rechercher un coach')
  await search.fill(COACH_ORGANIZATION)
  const option = grantDialog.getByRole('option', { name: COACH_ORGANIZATION })
  await expect(option).toBeVisible()
  await option.click()
  await grantDialog.getByLabel('Lecture des séances d’entraînement').check()
  await grantDialog.getByRole('button', { name: 'Créer le partage' }).click()
  const pendingRow = page.getByRole('row').filter({ hasText: 'En attente' }).first()
  await expect(pendingRow).toBeVisible()
  await expect(pendingRow).toContainText(COACH_ORGANIZATION)

  // 4) L'entrée `access_grant.created` (étape 3) et `access_grant.revoked`
  // (étape 2) apparaissent dans l'historique d'accès.
  await page.goto('/app/privacy/history')
  await expect(page.getByText('access_grant.created').first()).toBeVisible()
  await expect(page.getByText('access_grant.revoked').first()).toBeVisible()

  // Récupération du jeton ATHLETE avant le changement d'identité : la page
  // contient sinon le jeton du coach (les deux comptes partagent un seul page).
  await harvestRefresh(page, DEMO_ATHLETE)

  // 5) Le coach accepte l'invitation : l'état démo est restauré (1 partage
  // actif, à l'identique de l'état initial du run de fichier).
  const coachRefresh = await getRefreshToken(DEMO_COACH)
  await page.evaluate(
    (token) => window.localStorage.setItem('emg.auth.refresh', token),
    coachRefresh,
  )
  await page.goto('/app/coach/invitations')
  // Le modal « nouveau document à accepter » (F20) apparaît pour tout compte
  // encore non consentant (le coach démo n'en a jamais enregistré) : on le
  // ferme sans enregistrer — le parcours F20 ne couvre pas les consentements
  // du coach, qui n'ont rien à voir avec l'acceptation de l'invitation.
  await dismissConsentModal(page)
  const invitation = page
    .getByRole('listitem')
    .filter({ has: page.getByRole('button', { name: 'Accepter' }) })
    .first()
  await expect(invitation).toBeVisible()
  await invitation.getByRole('button', { name: 'Accepter' }).click()
  await expect(page.getByText('Aucune invitation pour le moment')).toBeVisible()

  await harvestRefresh(page, DEMO_COACH)
})

test('export : demande, suivi puis téléchargement de l’archive (vrai backend)', async ({
  page,
}) => {
  test.setTimeout(120_000)
  await seedSession(page, DEMO_ATHLETE)
  await page.goto('/app/privacy/export')
  await expect(page.getByRole('heading', { name: 'Confidentialité' })).toBeVisible()

  await page.getByRole('button', { name: 'Exporter mes données' }).click()
  // Suivi (poll tous les 3 s) : l'état « Terminé » apparaît. La génération
  // asynchrone dépend du worker — on laisse un grand budget à l'attente.
  await expect(page.getByText('Terminé')).toBeVisible({ timeout: 60_000 })

  const [download] = await Promise.all([
    page.waitForEvent('download', { timeout: 30_000 }),
    page.getByRole('button', { name: 'Télécharger l’archive (.zip)' }).click(),
  ])
  expect(download.suggestedFilename()).toMatch(/^emg-export-.*\.zip$/)
  const savedPath = join(tmpdir(), 'f20-export.zip')
  await download.saveAs(savedPath)
  // Contenu réel du zip (magic bytes) — jamais un fichier vide.
  const content = readFileSync(savedPath)
  expect(content.subarray(0, 4).toString('latin1')).toBe('PK\x03\x04')

  await harvestRefresh(page, DEMO_ATHLETE)
})

// --- Captures des pages F20 -----------------------------------------------------
interface CaptureRoute {
  name: string
  path: string
}

const PRIVACY_PAGES: readonly CaptureRoute[] = [
  { name: 'privacy', path: '/app/privacy' },
  { name: 'privacy-history', path: '/app/privacy/history' },
  { name: 'privacy-export', path: '/app/privacy/export' },
  { name: 'privacy-delete', path: '/app/privacy/delete' },
  { name: 'privacy-consents', path: '/app/privacy/consents' },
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

  await seedSession(page, DEMO_ATHLETE)
  await page.goto(route.path)
  // La modale de consentement (si la version n'est pas encore acceptée par le
  // compte démo — premier run) est fermée sans enregistrer : la coque n'est
  // pas atteignable tant qu'elle est ouverte (axe la masque), et les captures
  // doivent montrer la page, pas la modale.
  await dismissConsentModal(page)
  // Chaque page a un h1 (PageHeader de la coque).
  await expect(page.getByRole('heading', { level: 1 }).first()).toBeVisible()

  mkdirSync(OUT_DIR, { recursive: true })
  const file = join(OUT_DIR, `f20-${route.name}-${viewport.name}-${colorScheme}.png`)
  await page.screenshot({ path: file, fullPage: true })

  await harvestRefresh(page, DEMO_ATHLETE)
}

for (const viewport of VIEWPORTS) {
  for (const colorScheme of ['light', 'dark'] as const) {
    for (const route of PRIVACY_PAGES) {
      test(`capture ${route.name} / ${viewport.name} / ${colorScheme}`, async ({ page }) => {
        await captureRoute(page, route, viewport, colorScheme)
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
  test(`axe confidentialité ${colorScheme}`, async ({ page }) => {
    // 5 navigations complètes (restore de session à CHAQUE fois) + analyse axe :
    // bien au-delà du timeout de test de 30 s configuré dans playwright.config.ts.
    test.setTimeout(180_000)
    await page.addInitScript((theme) => window.localStorage.setItem('theme', theme), colorScheme)
    await page.setViewportSize({ width: 1440, height: 900 })
    await page.emulateMedia({ colorScheme, reducedMotion: 'reduce' })

    await page.goto('/')
    const refresh = await getRefreshToken(DEMO_ATHLETE)
    await page.evaluate((token) => window.localStorage.setItem('emg.auth.refresh', token), refresh)
    for (const route of PRIVACY_PAGES) {
      await page.goto(route.path)
      // Même traitement que les captures : la modale de consentement est fermée
      // sans enregistrer — axe vérifie la page, pas la modale.
      await dismissConsentModal(page)
      await expect(page.getByRole('heading', { level: 1 }).first()).toBeVisible()
      const violations = await axeViolations(page, colorScheme === 'dark')
      expect(violations, `axe ${route.name} (${colorScheme})`).toEqual([])
    }

    await harvestRefresh(page, DEMO_ATHLETE)
  })
}
