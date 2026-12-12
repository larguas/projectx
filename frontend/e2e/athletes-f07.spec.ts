import AxeBuilder from '@axe-core/playwright'
import { expect, test, type Page } from '@playwright/test'
import { mkdirSync } from 'node:fs'
import { join } from 'node:path'

// F07 : profils sportif/coach, partages par autorisations, équipes et sélecteur
// d'athlète actif — cycle de vie complet du partage contre le VRAI backend avec
// les comptes de démonstration (sportif + coach) : révocation immédiate → le
// sportif révoqué quitte le sélecteur du coach (le second sportif démo, ancre
// stable jamais révoquée, reste listé) → recréation du partage → acceptation de
// l'invitation → bascule sur les données du sportif partagé. L'état est
// restauré en fin de cycle (le partage repasse « actif »). Captures desktop
// 1440 px / mobile 390 px, thème clair et sombre, fichiers dans `.dev/screenshots/`.
const OUT_DIR = join('.dev', 'screenshots')
const API = 'http://127.0.0.1:8000'

const VIEWPORTS = [
  { name: 'desktop', width: 1440, height: 900 },
  { name: 'mobile', width: 390, height: 844 },
] as const

// Comptes de démonstration (make demo-data), e-mails vérifiés.
const DEMO_ATHLETE = { email: 'athlete@demo.local', password: 'Demo-Sportif-2026' }
const DEMO_COACH = { email: 'coach@demo.local', password: 'Demo-Coach-2026' }

// Libellés d'affichage réels : le backend renseigne `display_name` (« Prénom Nom »)
// pour tous les profils visibles — plus de repli sur le sport. Lucas (athlete2@demo.local)
// est le second sportif démo, partagé avec le coach depuis F16 : ancre stable jamais
// révoquée par une spec (cf. coach-f16.spec.ts), alors que le cycle F07 révoque et
// recrée le partage du premier sportif.
const ATHLETE_DISPLAY = 'Awa Sportive'
const ATHLETE2_DISPLAY = 'Lucas Haltérophile'
const COACH_ORGANIZATION = 'Cabinet Démo EMG'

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

/**
 * Ferme la modale de consentement si elle apparaît (compte encore non
 * consentant — ex. le coach démo : le parcours F07 ne couvre pas les
 * consentements). Fermeture sans enregistrement.
 *
 * La modale (F20) se décide à la réception de GET /privacy/consents/ : si des
 * documents requis manquent, elle s'ouvre — et masque alors tout le reste de
 * la page aux sélecteurs par rôle (le contenu passe en aria-hidden). Sur la
 * pile de dev, cette réponse n'arrive qu'en fin de démarrage (plusieurs
 * secondes après le goto) : une fenêtre fixe — l'ancienne était de 2 s — est
 * donc une course perdue d'avance. On attend la réponse elle-même (bornée),
 * puis on ferme la modale si elle est ouverte.
 */
async function dismissConsentModal(page: Page): Promise<void> {
  const modal = page.getByRole('dialog').first()
  await page
    .waitForResponse((response) => response.url().includes('/api/v1/privacy/consents'), {
      timeout: 20_000,
    })
    .catch(() => {
      // Réponse déjà reçue avant l'attente ou endpoint absent : la vérification
      // ci-dessous tranche dans les deux cas.
    })
  try {
    await expect(modal).toBeVisible({ timeout: 3_000 })
  } catch {
    // Aucun document requis manquant : pas de modale.
    return
  }
  await modal.getByRole('button', { name: 'Plus tard' }).click()
  await expect(modal).toBeHidden()
}

/**
 * Le goto se résout sur l'événement « load » — avant le démarrage de React :
 * au premier instant, le DOM est vide et le repli Suspense pas encore monté.
 * La coque charge ensuite ses routes en différé : sur la pile de dev, le chunk
 * de la route est transformé à la demande par Vite et la première peinture peut
 * demander plusieurs secondes — le repli « Chargement de l'application… » reste
 * alors affiché dans <main>, et toute assertion immédiate échoue dans la
 * fenêtre par défaut de 5 s. On attend donc : (1) l'apparition de la coque
 * (démarrage React), puis (2) la disparition du repli (chunk résolu — déjà
 * résolu à l'étape 1 dans le cas le plus rapide, l'attente est alors immédiate).
 */
async function waitRouteLoaded(page: Page): Promise<void> {
  await expect(page.locator('main')).toBeVisible({ timeout: 20_000 })
  await expect(page.getByText('Chargement de l’application…').first()).toBeHidden({
    timeout: 20_000,
  })
}

// --- Cycle de vie du partage (vrai backend, état restauré en fin de cycle) ----
test.describe('cycle de vie d’un partage sportif → coach (vrai backend)', () => {
  test('sportif : révocation immédiate d’un partage actif', async ({ page }) => {
    await seedSession(page, DEMO_ATHLETE)
    await page.goto('/app/account/sharing')
    await waitRouteLoaded(page)

    // Le partage démo (coach « Cabinet Démo EMG ») est actif ; seul ce rangée porte le bouton.
    const activeRow = page.getByRole('row').filter({ hasText: 'Actif' }).first()
    await expect(activeRow).toBeVisible()
    await expect(activeRow.getByText(COACH_ORGANIZATION)).toBeVisible()

    await activeRow.getByRole('button', { name: 'Révoquer' }).click()
    const dialog = page.getByRole('dialog')
    await expect(dialog.getByRole('heading', { name: 'Révoquer ce partage ?' })).toBeVisible()
    await dialog.getByRole('button', { name: 'Révoquer le partage' }).click()

    // Révocation immédiate : plus aucun badge « Actif », la ligne passe « Révoqué ».
    await expect(page.getByRole('row').filter({ hasText: 'Actif' })).toHaveCount(0)
    await expect(page.getByRole('row').filter({ hasText: 'Révoqué' }).first()).toBeVisible()

    await harvestRefresh(page, DEMO_ATHLETE)
  })

  test('coach : la révocation retire le sportif du sélecteur (ancre stable intacte)', async ({
    page,
  }) => {
    await seedSession(page, DEMO_COACH)
    await page.goto('/app')
    await dismissConsentModal(page)
    await waitRouteLoaded(page)

    // Le coach n’a pas de propre profil sportif : le sélecteur liste les sportifs
    // qui lui ont accordé un partage actif — donc jamais vide tant qu’il en subsiste
    // un (déclencheur actif, pas d’item « Moi » fantôme). La révocation du test
    // précédent a retiré le premier sportif ; le second (ancre stable du démo,
    // jamais révoquée par une spec — cf. F16) reste listé, seul.
    const trigger = page.getByRole('button', { name: /Athlète actif/ })
    await expect(trigger).toBeVisible()
    await expect(trigger).toBeEnabled()

    await trigger.click()
    const menu = page.getByRole('menu')
    await expect(menu).toBeVisible()
    await expect(menu.getByRole('menuitemradio', { name: ATHLETE2_DISPLAY })).toBeVisible()
    await expect(menu.getByRole('menuitemradio', { name: ATHLETE_DISPLAY })).toHaveCount(0)
    await page.keyboard.press('Escape')

    await harvestRefresh(page, DEMO_COACH)
  })

  test('sportif : recréation du partage via l’annuaire des coachs → en attente', async ({
    page,
  }) => {
    await seedSession(page, DEMO_ATHLETE)
    await page.goto('/app/account/sharing')
    await waitRouteLoaded(page)

    await page.getByRole('button', { name: 'Nouveau partage' }).click()
    const dialog = page.getByRole('dialog')

    // Désignation du destinataire : recherche dans l’annuaire (e-mail jamais exposé).
    const search = dialog.getByLabel('Rechercher un coach')
    await search.fill(COACH_ORGANIZATION)
    const option = dialog.getByRole('option', { name: COACH_ORGANIZATION })
    await expect(option).toBeVisible()
    await option.click()

    // Scopes cochés avec explications ; durée optionnelle laissée vide.
    await dialog.getByLabel('Lecture des séances d’entraînement').check()
    await dialog.getByRole('button', { name: 'Créer le partage' }).click()

    // Le nouveau partage apparaît « En attente » : le coach doit l’accepter.
    const pendingRow = page.getByRole('row').filter({ hasText: 'En attente' }).first()
    await expect(pendingRow).toBeVisible()
    await expect(pendingRow.getByText(COACH_ORGANIZATION)).toBeVisible()

    await harvestRefresh(page, DEMO_ATHLETE)
  })

  test('coach : acceptation de l’invitation reçue', async ({ page }) => {
    await seedSession(page, DEMO_COACH)
    await page.goto('/app/coach/invitations')
    // Le modal « nouveau document à accepter » (F20) apparaît pour tout compte
    // encore non consentant (le coach démo n'en a jamais enregistré) : on le
    // ferme sans enregistrer — le parcours F07 ne couvre pas les consentements.
    await dismissConsentModal(page)
    await waitRouteLoaded(page)

    // L’invitation ne peut pas nommer le sportif (écart backend : pas de profil
    // imbriqué sur le grant) : la carte liste scopes/expiration et le bouton.
    // (Liste en cartes <ul>/<li>, pas un tableau.)
    const invitation = page
      .getByRole('listitem')
      .filter({ has: page.getByRole('button', { name: 'Accepter' }) })
      .first()
    await expect(invitation).toBeVisible()
    await invitation.getByRole('button', { name: 'Accepter' }).click()

    // Acceptée : l’invitation disparaît de la liste (état vide).
    await expect(page.getByText('Aucune invitation pour le moment')).toBeVisible()

    await harvestRefresh(page, DEMO_COACH)
  })

  test('coach : « Mes sportifs » + bascule sur les données du sportif partagé', async ({
    page,
  }) => {
    await seedSession(page, DEMO_COACH)
    await page.goto('/app/coach/my-athletes')
    await dismissConsentModal(page)
    await waitRouteLoaded(page)

    // Le sportif partagé apparaît avec son niveau d’accès (lecture seule).
    // (Liste en cartes <ul>/<li>, pas un tableau.)
    const row = page.getByRole('listitem').filter({ hasText: ATHLETE_DISPLAY }).first()
    await expect(row).toBeVisible()
    await expect(row.getByText('Lecture', { exact: true })).toBeVisible()

    // Accès rapide : sélectionne l’athlète actif et revient au tableau de bord.
    await row.getByRole('button', { name: 'Consulter ses données' }).click()
    await page.waitForURL('**/app')
    await expect(page.getByText(`Vous consultez les données de ${ATHLETE_DISPLAY}.`)).toBeVisible()

    // Le sélecteur reflète la sélection en cours.
    const trigger = page.getByRole('button', { name: /Athlète actif/ })
    await expect(trigger).toContainText(ATHLETE_DISPLAY)

    await harvestRefresh(page, DEMO_COACH)
  })
})

// --- Captures des écrans F07 ----------------------------------------------------
interface CaptureRoute {
  name: string
  path: string
}

// Côté sportif : le profil est renseigné (données démo), un partage actif existe
// après le cycle ci-dessus, l'équipe démo a deux membres.
const ATHLETE_PAGES: readonly CaptureRoute[] = [
  { name: 'app-dashboard', path: '/app' },
  { name: 'account-profile', path: '/app/account/sport' },
  { name: 'account-sharing', path: '/app/account/sharing' },
  { name: 'account-teams', path: '/app/account/teams' },
]

// Côté coach : profil coach en mode édition, sportif partagé visible.
const COACH_PAGES: readonly CaptureRoute[] = [
  { name: 'coach-app-dashboard', path: '/app' },
  { name: 'coach-profile', path: '/app/coach/profile' },
  { name: 'coach-my-athletes', path: '/app/coach/my-athletes' },
]

async function captureRoute(
  page: Page,
  account: DemoAccount,
  prefix: string,
  route: CaptureRoute,
  viewport: (typeof VIEWPORTS)[number],
  colorScheme: 'light' | 'dark',
): Promise<void> {
  await page.addInitScript((theme) => window.localStorage.setItem('theme', theme), colorScheme)
  await page.setViewportSize({ width: viewport.width, height: viewport.height })
  await page.emulateMedia({ colorScheme, reducedMotion: 'reduce' })

  await seedSession(page, account)
  await page.goto(route.path)
  if (account.email === DEMO_COACH.email) await dismissConsentModal(page)
  await waitRouteLoaded(page)
  // Chaque écran a un h1 (PageHeader de la coque, ou du tableau de bord).
  await expect(page.getByRole('heading', { level: 1 }).first()).toBeVisible()

  mkdirSync(OUT_DIR, { recursive: true })
  const file = join(OUT_DIR, `f07-${prefix}-${route.name}-${viewport.name}-${colorScheme}.png`)
  await page.screenshot({ path: file, fullPage: true })

  await harvestRefresh(page, account)
}

for (const viewport of VIEWPORTS) {
  for (const colorScheme of ['light', 'dark'] as const) {
    for (const route of ATHLETE_PAGES) {
      test(`capture ${route.name} / ${viewport.name} / ${colorScheme}`, async ({ page }) => {
        await captureRoute(page, DEMO_ATHLETE, '', route, viewport, colorScheme)
      })
    }
    for (const route of COACH_PAGES) {
      test(`capture ${route.name} / ${viewport.name} / ${colorScheme}`, async ({ page }) => {
        await captureRoute(page, DEMO_COACH, '', route, viewport, colorScheme)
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
  test(`axe hub sportifs ${colorScheme} (sportif + coach)`, async ({ page }) => {
    // 12 navigations complètes (restore de session à chaque fois) + analyse axe :
    // bien au-delà du timeout de test de 30 s configuré dans playwright.config.ts.
    test.setTimeout(180_000)
    await page.addInitScript((theme) => window.localStorage.setItem('theme', theme), colorScheme)
    await page.setViewportSize({ width: 1440, height: 900 })
    await page.emulateMedia({ colorScheme, reducedMotion: 'reduce' })

    // Deux comptes dans le même contexte : on pose explicitement le refresh du
    // compte courant (le script de seed conditionnel ne réécrirait pas un jeton
    // déjà présent, celui du compte précédent). `about:blank` bloque
    // localStorage : on part d'abord sur l'origine de l'app.
    await page.goto('/')
    for (const [account, routes] of [
      [DEMO_ATHLETE, ATHLETE_PAGES],
      [DEMO_COACH, COACH_PAGES],
    ] as const) {
      const refresh = await getRefreshToken(account)
      await page.evaluate(
        (token) => window.localStorage.setItem('emg.auth.refresh', token),
        refresh,
      )
      for (const route of routes) {
        await page.goto(route.path)
        if (account.email === DEMO_COACH.email) await dismissConsentModal(page)
        await waitRouteLoaded(page)
        await expect(page.getByRole('heading', { level: 1 }).first()).toBeVisible()
        const violations = await axeViolations(page, colorScheme === 'dark')
        expect(violations, `axe ${account.email} / ${route.name} (${colorScheme})`).toEqual([])
      }
    }

    await harvestRefresh(page, DEMO_COACH)
  })
}
