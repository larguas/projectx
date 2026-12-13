import AxeBuilder from '@axe-core/playwright'
import { expect, test, type Page } from '@playwright/test'
import { mkdirSync } from 'node:fs'
import { join } from 'node:path'

// F24 : suivi des mensurations corporelles contre le VRAI backend (données de
// démonstration) — onglet « Mensurations » de la page « Poids & mensurations ».
//
// État de la démo documenté par cette spec (seed_demo.py, bloc « measurements ») :
// - Awa (athlete@demo.local) : 4 relevés ~toutes les 3 semaines (tête → pieds),
//   la taille resserre avec la perte de poids (87,5 → 84 cm) ; le dernier
//   relevé porte la note « Après stage vélo » ; les points des MEMBRES portent
//   une valeur par côté (droite légèrement dominante — profil droitier) ;
// - Lucas (athlete2@demo.local) : prise de volume biceps 38,5 → 40 cm, gauche
//   dominante (contre-état ; non exercé ici — un seul compte par run pour
//   rester sous le throttle de login).
//
// Les tests écrivent une séance réelle puis nettoient via l'API (avant et
// après) : la démo reste dans son état documenté après chaque run.
const OUT_DIR = join('.dev', 'screenshots')
const API = 'http://127.0.0.1:8000'

const VIEWPORTS = [
  { name: 'desktop', width: 1440, height: 900 },
  { name: 'mobile', width: 390, height: 844 },
] as const

// Compte de démonstration (make demo-data), e-mail vérifié.
const DEMO_USER = { email: 'athlete@demo.local', password: 'Demo-Sportif-2026' }

// Références du run, résolues dans le beforeAll (aucun id en dur).
const refs: { athleteId: string } = { athleteId: '' }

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
    throw new Error(`f24 : login ${account.email} HTTP ${response.status}`)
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

/** Refresh → access du compte courant (met le cache à jour pour la suite).
 *
 *  Le jeton en cache peut avoir été tourné par la PAGE entre deux tests (le
 *  backend blackliste l'ancien à chaque rotation) : en cas de 401, un login
 *  frais est tenté une fois — le throttle est géré par la boucle d'attente de
 *  getRefreshToken.
 */
async function accessToken(account: { email: string; password: string }): Promise<string> {
  for (let attempt = 0; ; attempt += 1) {
    const refresh = await getRefreshToken(account)
    const response = await fetch(`${API}/api/v1/auth/refresh/`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ refresh }),
    })
    if (response.ok) {
      const { access, refresh: rotated } = (await response.json()) as {
        access: string
        refresh: string
      }
      refreshCache[account.email] = rotated
      return access
    }
    if (response.status === 401 && attempt === 0) {
      refreshCache[account.email] = null // tourné/blacklisté : login frais
      continue
    }
    throw new Error(`accessToken : refresh HTTP ${response.status}`)
  }
}

/** Appel API brut avec jeton d'accès (nettoyage du run, pas le client généré). */
async function apiFetch(
  token: string,
  method: 'GET' | 'DELETE',
  path: string,
): Promise<{ status: number; body: Record<string, unknown> }> {
  const response = await fetch(`${API}${path}`, {
    method,
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
  })
  let parsed: Record<string, unknown> = {}
  try {
    parsed = (await response.json()) as Record<string, unknown>
  } catch {
    // Corps vide (204) : rien à parser.
  }
  return { status: response.status, body: parsed }
}

/** Date du jour au format ISO (YYYY-MM-DD), fuseau local (comme le formulaire). */
function todayIso(): string {
  const now = new Date()
  const month = String(now.getMonth() + 1).padStart(2, '0')
  const day = String(now.getDate()).padStart(2, '0')
  return `${now.getFullYear()}-${month}-${day}`
}

/** Supprime toute séance du jour (résidu d'un run précédent) — idempotence. */
async function cleanTodayEntries(): Promise<void> {
  const access = await accessToken(DEMO_USER)
  const today = todayIso()
  const list = await apiFetch(
    access,
    'GET',
    `/api/v1/athletes/${refs.athleteId}/body-measurements/?from=${today}&to=${today}`,
  )
  if (list.status !== 200) throw new Error(`f24 : liste des séances HTTP ${list.status}`)
  const rows = (list.body.results ?? []) as Array<{ id: string }>
  for (const row of rows) {
    const removed = await apiFetch(
      access,
      'DELETE',
      `/api/v1/athletes/${refs.athleteId}/body-measurements/${row.id}/`,
    )
    if (removed.status !== 204) throw new Error(`f24 : nettoyage HTTP ${removed.status}`)
  }
}

/** Chargement commun : onglet « Mensurations » (coque F24, `?tab=measurements`).
 *
 *  Timeout allongé : premier chargement sur un serveur Vite frais peut forcer
 *  une re-optimisation des dépendances. */
async function gotoMeasurements(page: Page): Promise<void> {
  await page.goto('/app/body-weight?tab=measurements')
  await expect(page.getByRole('heading', { level: 1, name: 'Poids & mensurations' })).toBeVisible({
    timeout: 30_000,
  })
  await expect(page.getByRole('tab', { name: 'Mensurations' })).toHaveAttribute(
    'aria-selected',
    'true',
  )
}

test.describe('F24 : suivi des mensurations (vrai backend)', () => {
  test.describe.configure({ mode: 'serial' })

  test.beforeAll(async () => {
    // accessToken() se recharge seul en cas de jeton tourné entre deux runs.
    const access = await accessToken(DEMO_USER)

    // Profil athlète du compte de démonstration (aucun id en dur).
    const athletes = await apiFetch(access, 'GET', '/api/v1/athletes/?page=1&page_size=5')
    expect(athletes.status).toBe(200)
    const athleteRows = (athletes.body.results ?? []) as Array<{ id: string; email: string | null }>
    const own = athleteRows.find((row) => row.email === DEMO_USER.email)
    if (!own) throw new Error('f24 : profil athlète du compte de démonstration introuvable')
    refs.athleteId = own.id

    // Nettoyage PRÉALABLE : aucune séance du jour ne doit traîner d'un run
    // précédent — sinon les assertions d'état de démo ci-dessous échouent et le
    // nettoyage ne serait jamais atteint : blocage en chaîne entre les runs.
    await cleanTodayEntries()

    // État de la démo documenté par cette spec : si ces préconditions changent
    // (nouveau seed), la spec doit être mise à jour.
    const progress = await apiFetch(
      access,
      'GET',
      `/api/v1/athletes/${refs.athleteId}/body-measurements/progress/`,
    )
    expect(progress.status).toBe(200)
    expect(
      (progress.body.session_count as number | undefined) ?? 0,
      'démo : séances de mensurations attendues (seed Awa)',
    ).toBeGreaterThanOrEqual(4)

    // Catalogue : 9 points du catalogue figé côté backend (feature 17).
    const sites = await apiFetch(
      access,
      'GET',
      `/api/v1/athletes/${refs.athleteId}/body-measurements/sites/`,
    )
    expect(sites.status).toBe(200)
    expect((sites.body as unknown as unknown[]).length, 'catalogue : 9 points').toBe(9)

    console.log(`[f24] athlète=${refs.athleteId}`)
  })

  // --- Parcours contre le vrai backend -------------------------------------------

  test('affichage : courbes multi-séries (cases à cocher) et historique', async ({ page }) => {
    await seedSession(page, DEMO_USER)
    await gotoMeasurements(page)

    // Carte de courbes : TOUTES les séries affichées par défaut (relevés de la
    // démo « tête → pieds », membres par côté) — le bouton « Courbes » porte le
    // compteur visible/total et ouvre la liste à cases à cocher.
    await expect(page.getByText('Progression des mensurations')).toBeVisible({ timeout: 30_000 })
    const curvesButton = page.getByRole('button', { name: /Courbes/ })
    await expect(curvesButton).toBeVisible()
    await expect(curvesButton).toContainText(/\d+\/\d+/)

    // Légende : une entrée par série visible (le tronc et les deux côtés).
    const legend = page.getByRole('list', { name: 'Légende du graphique' })
    await expect(legend).toContainText('Cou')
    await expect(legend).toContainText('Biceps (côté gauche)')
    await expect(legend).toContainText('Biceps (côté droit)')

    // Décocher « Cou » : sa série quitte la légende (case décochée).
    await curvesButton.click()
    const neckCheckbox = page.getByRole('checkbox', { name: 'Cou', exact: true })
    await expect(neckCheckbox).toBeChecked()
    await neckCheckbox.click()
    await expect(neckCheckbox).not.toBeChecked()
    await expect(legend).not.toContainText('Cou')
    await page.keyboard.press('Escape')

    // Historique : relevés de la démo (note du dernier relevé du seed).
    await expect(page.getByText('Historique des mensurations')).toBeVisible()
    await expect(page.getByText(/Après stage vélo/)).toBeVisible()

    await expect(page.locator('[data-skeleton]')).toHaveCount(0)
    await harvestRefresh(page, DEMO_USER)
  })

  test('créer un relevé du jour (dialogue → POST réel), puis nettoyer', async ({ page }) => {
    await seedSession(page, DEMO_USER)
    await gotoMeasurements(page)

    await page.getByRole('button', { name: 'Nouvelles mensurations' }).click()
    const dialog = page.getByRole('dialog')
    await expect(dialog).toBeVisible({ timeout: 30_000 })
    await expect(dialog.getByText('Nouvelles mensurations')).toBeVisible()

    // Parité corps/liste : clic sur un marqueur du mannequin → le champ
    // clavier équivalent est focalisé. (spinbutton : évite le marqueur du
    // mannequin, dont le aria-label « Mesurer Poitrine » contient le nom.)
    await dialog.getByRole('button', { name: 'Mesurer Poitrine' }).click()
    await expect(dialog.getByRole('spinbutton', { name: 'Poitrine' })).toBeFocused()

    // Saisie par la liste clavier (parité avec le mannequin).
    await dialog.getByRole('spinbutton', { name: 'Taille' }).fill('84.5')
    await dialog.getByRole('button', { name: 'Enregistrer' }).click()

    // Dialogue fermé, relevé visible dans l'historique (1 point saisi).
    await expect(dialog).toBeHidden({ timeout: 30_000 })
    await expect(page.getByText('1 point')).toBeVisible()

    // Nettoyage : la démo reste dans son état documenté.
    // (Récolte D'ABORD : la page a déjà consommé le jeton en cache — la
    // rotation côté backend blackliste l'ancien, le nettoyage s'en servirait
    // en 401. Pas de récolte après : le nettoyage tourne le jeton côté API,
    // celui de la page est périmé et écraserait le cache.)
    await harvestRefresh(page, DEMO_USER)
    await cleanTodayEntries()
  })

  test('bilatéral : choix du côté (les deux / gauche / droite), puis nettoyer', async ({
    page,
  }) => {
    await seedSession(page, DEMO_USER)
    await gotoMeasurements(page)

    await page.getByRole('button', { name: 'Nouvelles mensurations' }).click()
    const dialog = page.getByRole('dialog')
    await expect(dialog).toBeVisible({ timeout: 30_000 })

    // Défaut : « les deux côtés » → un champ (et un marqueur) par côté.
    await expect(dialog.getByRole('spinbutton', { name: 'Biceps (côté gauche)' })).toBeVisible()
    await expect(dialog.getByRole('spinbutton', { name: 'Biceps (côté droit)' })).toBeVisible()

    // Une valeur par côté : le mannequin marque chaque côté (parité corps/liste).
    await dialog.getByRole('spinbutton', { name: 'Biceps (côté gauche)' }).fill('34')
    await dialog.getByRole('spinbutton', { name: 'Biceps (côté droit)' }).fill('35')
    await expect(dialog.getByRole('button', { name: 'Biceps (côté gauche) : 34 cm' })).toBeVisible()
    await expect(dialog.getByRole('button', { name: 'Biceps (côté droit) : 35 cm' })).toBeVisible()

    // Passage à « côté gauche » uniquement : le champ droit est démonté.
    await dialog.getByRole('combobox', { name: 'Biceps — côtés mesurés' }).click()
    await page.getByRole('option', { name: 'Côté gauche' }).click()
    await expect(dialog.getByRole('spinbutton', { name: 'Biceps (côté droit)' })).toHaveCount(0)
    await expect(dialog.getByRole('spinbutton', { name: 'Biceps (côté gauche)' })).toBeVisible()

    // Enregistrement réel (1 point saisi : biceps gauche — valeur conservée).
    await dialog.getByRole('button', { name: 'Enregistrer' }).click()
    await expect(dialog).toBeHidden({ timeout: 30_000 })
    await expect(page.getByText('1 point')).toBeVisible()

    await harvestRefresh(page, DEMO_USER)
    await cleanTodayEntries()
  })

  // --- Captures d'écran (desktop 1440 px / mobile 390 px, clair et sombre) ------

  type CaptureState = {
    id: string
    /** Page chargée avec ses données réelles (courbes, historique). */
    ready: (page: Page) => Promise<void>
    /** Interaction après chargement (ouvrir un dialogue…), avec ses attes. */
    interact?: (page: Page) => Promise<void>
  }

  const CAPTURE_STATES: CaptureState[] = [
    {
      id: 'page',
      // Attendre la TAILLE RÉELLE et STABLE du graphique (pas seulement sa
      // présence) : un conteneur mesuré avant que la carte soit étirée — ou une
      // tuile de peinture périmée lors de la capture fullPage — produirait une
      // capture avec un mini-graphe (artefact observé de façon intermittente).
      ready: async (page) => {
        await expect(page.locator('.recharts-line-dots circle').first()).toBeVisible({
          timeout: 30_000,
        })
        const surfaceHeight = () =>
          page.evaluate(
            () => document.querySelector('.recharts-surface')?.getBoundingClientRect().height ?? 0,
          )
        await page.waitForFunction(
          () => {
            const surface = document.querySelector('.recharts-surface')
            return surface !== null && surface.getBoundingClientRect().height > 200
          },
          undefined,
          { timeout: 30_000 },
        )
        // Deux lectures identiques espacées : la mise en page est stabilisée.
        let previous = -1
        for (let attempt = 0; attempt < 20; attempt += 1) {
          const current = await surfaceHeight()
          if (current > 200 && current === previous) break
          previous = current
          await page.waitForTimeout(250)
        }
      },
    },
    {
      id: 'session-dialog',
      ready: (page) =>
        expect(page.getByText('Historique des mensurations')).toBeVisible({ timeout: 30_000 }),
      interact: async (page) => {
        await page.getByRole('button', { name: 'Nouvelles mensurations' }).click()
        await expect(page.getByRole('dialog').getByText('Nouvelles mensurations')).toBeVisible()
      },
    },
    {
      id: 'session-dialog-back',
      ready: (page) =>
        expect(page.getByText('Historique des mensurations')).toBeVisible({ timeout: 30_000 }),
      interact: async (page) => {
        await page.getByRole('button', { name: 'Nouvelles mensurations' }).click()
        const dialog = page.getByRole('dialog')
        await expect(dialog).toBeVisible()
        // Vue dos : marqueurs hanches/mollet (silhouette différente).
        await dialog.getByRole('radio', { name: 'Dos' }).click()
        await expect(dialog.getByRole('spinbutton', { name: 'Hanches' })).toBeVisible()
      },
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

    await seedSession(page, DEMO_USER)
    await gotoMeasurements(page)
    await state.ready(page)
    if (state.interact) await state.interact(page)
    await expect(page.locator('[data-skeleton]')).toHaveCount(0)
    // Laisse le graphique terminer son rendu avant la capture.
    await page.waitForTimeout(400)

    mkdirSync(OUT_DIR, { recursive: true })
    const file = join(
      OUT_DIR,
      `f24-app-body-measurements-${state.id}-${viewport.name}-${colorScheme}.png`,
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
  // specs F05/F07/F14/F22 — le contraste passe sous le seuil AA pour ce couple
  // précis).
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

  test('axe mensurations (clair, données réelles)', async ({ page }) => {
    test.setTimeout(180_000)
    await page.addInitScript((theme) => window.localStorage.setItem('theme', theme), 'light')
    await page.setViewportSize({ width: 1440, height: 900 })
    await page.emulateMedia({ colorScheme: 'light', reducedMotion: 'reduce' })

    await seedSession(page, DEMO_USER)
    await gotoMeasurements(page)
    await expect(page.locator('.recharts-line-dots circle').first()).toBeVisible({
      timeout: 30_000,
    })
    const violations = await axeViolations(page, false)
    expect(
      violations.map((v) => `${v.id} (${v.nodes.length})`),
      'axe mensurations (clair)',
    ).toEqual([])

    await harvestRefresh(page, DEMO_USER)
  })

  test('axe mensurations (sombre, données réelles)', async ({ page }) => {
    test.setTimeout(180_000)
    await page.addInitScript((theme) => window.localStorage.setItem('theme', theme), 'dark')
    await page.setViewportSize({ width: 1440, height: 900 })
    await page.emulateMedia({ colorScheme: 'dark', reducedMotion: 'reduce' })

    await seedSession(page, DEMO_USER)
    await gotoMeasurements(page)
    await expect(page.locator('.recharts-line-dots circle').first()).toBeVisible({
      timeout: 30_000,
    })
    const violations = await axeViolations(page, true)
    expect(
      violations.map((v) => `${v.id} (${v.nodes.length})`),
      'axe mensurations (sombre)',
    ).toEqual([])

    await harvestRefresh(page, DEMO_USER)
  })
})
