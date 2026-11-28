import AxeBuilder from '@axe-core/playwright'
import { expect, test, type Page } from '@playwright/test'
import { mkdirSync } from 'node:fs'
import { join } from 'node:path'

// F08 : capteurs, exercices et entraînements — parcours complet contre le VRAI
// backend avec les données de démonstration : enregistrement d'un capteur
// prototype_v1 (doublon de série → message clair, puis succès), bibliothèque
// d'exercices (filtres groupe/recherche synchronisés URL, globaux en lecture
// seule, création personnelle avec muscles et rôles), entraînement ordonné
// (constructeur : ajout depuis la bibliothèque, réordonnancement souris ET
// clavier, séries/répétitions cibles, sauvegarde via PUT workouts/{id}/exercises/).
// Captures desktop 1440 px / mobile 390 px, thème clair et sombre.
const OUT_DIR = join('.dev', 'screenshots')
const API = 'http://127.0.0.1:8000'

const VIEWPORTS = [
  { name: 'desktop', width: 1440, height: 900 },
  { name: 'mobile', width: 390, height: 844 },
] as const

// Comptes de démonstration (make demo-data), e-mails vérifiés.
const DEMO_ATHLETE = { email: 'athlete@demo.local', password: 'Demo-Sportif-2026' }
const DEMO_COACH = { email: 'coach@demo.local', password: 'Demo-Coach-2026' }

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
 * Ferme la modale de consentement si elle apparaît (compte encore non consentant —
 * ex. le coach démo fraîchement restauré : le parcours F08 ne couvre pas les
 * consentements). Fermeture sans enregistrement, même convention que F07/F20.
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

/**
 * Idempotence : supprime les artefacts d'un run précédent (noms fixes, pas de
 * conflits strict-mode), de sorte que chaque run part de l'état démo attendu.
 */
async function cleanupPreviousRun(): Promise<void> {
  // Un refresh suffit : /auth/refresh/ échange contre un access sans consommer
  // le budget de login (rotation : on met le cache à jour avec le nouveau).
  const refresh = await getRefreshToken(DEMO_ATHLETE)
  const response = await fetch(`${API}/api/v1/auth/refresh/`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ refresh }),
  })
  if (!response.ok) throw new Error(`cleanup : refresh HTTP ${response.status}`)
  const { access, refresh: rotated } = (await response.json()) as {
    access: string
    refresh: string
  }
  refreshCache[DEMO_ATHLETE.email] = rotated
  const headers = { Authorization: `Bearer ${access}` }

  const targets: Array<{
    listUrl: string
    match: (r: Record<string, unknown>) => boolean
    label: string
  }> = [
    {
      listUrl: `${API}/api/v1/workouts/`,
      match: (r) => String(r.name).startsWith('Push E2E F08'),
      label: 'name',
    },
    {
      listUrl: `${API}/api/v1/exercises/`,
      match: (r) => r.name === 'Curl EZ E2E',
      label: 'name',
    },
    {
      listUrl: `${API}/api/v1/devices/`,
      match: (r) => String(r.serial_number).startsWith('EMG-E2E-F08-'),
      label: 'serial',
    },
  ]
  for (const { listUrl, match, label } of targets) {
    let url: string | null = listUrl
    while (url !== null) {
      const response = await fetch(url, { headers })
      if (!response.ok) throw new Error(`cleanup : GET ${url} HTTP ${response.status}`)
      const body = (await response.json()) as {
        next: string | null
        results: Record<string, unknown>[]
      }
      for (const row of body.results) {
        if (match(row)) {
          const del = await fetch(`${listUrl}${row.id}/`, { method: 'DELETE', headers })
          if (!del.ok)
            throw new Error(`cleanup : DELETE ${label} id=${String(row.id)} HTTP ${del.status}`)
        }
      }
      url =
        body.next === null ? null : body.next.startsWith('http') ? body.next : `${API}${body.next}`
    }
  }
}

test.describe('F08 : capteurs, exercices, entraînements (vrai backend)', () => {
  test.beforeAll(async () => {
    await cleanupPreviousRun()
  })

  test('capteurs : liste, capacités du modèle, doublon de série → message clair, enregistrement', async ({
    page,
  }) => {
    await seedSession(page, DEMO_ATHLETE)
    await page.goto('/app/devices')
    await dismissConsentModal(page)

    // Le capteur démo est visible avec son modèle et son statut.
    const row = page.getByRole('row').filter({ hasText: 'EMG-DEMO-0001' })
    await expect(row).toBeVisible()
    await expect(row.getByText('Actif')).toBeVisible()

    // Détail : capacités du modèle prototype_v1 (8 canaux, fréquences 250/500/1000 Hz).
    await row.getByRole('button', { name: 'Détail' }).click()
    const detail = page.getByRole('dialog')
    await expect(detail.getByText('Capacités du modèle')).toBeVisible()
    await expect(detail.getByText('8')).toBeVisible()
    await expect(detail.getByText('250')).toBeVisible()
    await page.keyboard.press('Escape')

    // Enregistrement : doublon de numéro de série → message dédié (409 conflict).
    await page.getByRole('button', { name: 'Enregistrer un capteur' }).click()
    const dialog = page.getByRole('dialog')
    await dialog.getByLabel('Modèle').click()
    await page.getByRole('option', { name: 'EMG — prototype_v1' }).click()
    await dialog.getByLabel('Numéro de série').fill('EMG-DEMO-0001')
    await dialog.getByRole('button', { name: 'Enregistrer le capteur' }).click()
    await expect(dialog.getByRole('alert')).toContainText(
      'Ce numéro de série est déjà enregistré pour ce modèle.',
    )

    // Numéro de série unique (horodatage : un run ne crée jamais de doublon) → succès.
    const serial = `EMG-E2E-F08-${Date.now()}`
    await dialog.getByLabel('Numéro de série').fill(serial)
    await dialog.getByRole('button', { name: 'Enregistrer le capteur' }).click()
    await expect(page.getByRole('row').filter({ hasText: serial })).toBeVisible()

    await harvestRefresh(page, DEMO_ATHLETE)
  })

  test('exercices : filtres groupe/recherche (URL), globaux en lecture seule, création personnelle', async ({
    page,
  }) => {
    await seedSession(page, DEMO_ATHLETE)
    await page.goto('/app/exercises')
    await dismissConsentModal(page)

    // Bibliothèque globale de démonstration : 18 exercices (15 bibliothèque v1
    // + 3 cyclisme) — le compte est celui de la base démo, reflété par le backend.
    await expect(page.getByText(/^18 exercice\(s\) visible\(s\)$/)).toBeVisible()

    // Filtre par groupe musculaire : « Bras » → Bicep Curl visible, Calf Raise non.
    await page.getByLabel('Filtrer par groupe musculaire').click()
    // exact : « Avant-bras » contient « bras » (recherche sous-chaîne sinon).
    await page.getByRole('option', { name: 'Bras', exact: true }).click()
    await expect(page.getByText('Bicep Curl')).toBeVisible()
    await expect(page.getByText('Calf Raise')).not.toBeVisible()

    // La recherche est transmise au backend (URL synchronisée) et se combine
    // au filtre de groupe : « bench » + Bras → seul Bench Press passe les deux.
    const search = page.getByRole('searchbox', { name: 'Rechercher un exercice' })
    await search.fill('bench')
    await expect(page.getByText('Bench Press')).toBeVisible()
    await expect(page.getByText('Bicep Curl')).not.toBeVisible()

    // État vide filtré : un terme qui ne correspond à aucun exercice.
    await search.fill('zzz-inexistant')
    await expect(page.getByText('Aucun exercice ne correspond')).toBeVisible()
    await search.fill('')

    // Les exercices globaux sont en lecture seule : aucune action d'édition.
    const globalRow = page.getByRole('row').filter({ hasText: 'Bicep Curl' })
    await expect(globalRow).toBeVisible()
    await expect(globalRow.getByText('Global')).toBeVisible()
    await expect(globalRow.getByRole('button', { name: 'Modifier' })).not.toBeVisible()

    // Création d'un exercice personnel avec un muscle et son rôle.
    await page.getByRole('button', { name: 'Nouvel exercice' }).click()
    const dialog = page.getByRole('dialog')
    await dialog.getByLabel('Nom de l’exercice').fill('Curl EZ E2E')
    // Sélecteur de muscles : recherche normalisée (accents), muscle coché, rôle par défaut.
    await dialog.getByRole('searchbox', { name: 'Rechercher un muscle' }).fill('biceps')
    const biceps = dialog.getByLabel('Biceps brachial')
    await expect(biceps).toBeVisible()
    await biceps.check()
    await expect(dialog.getByRole('combobox', { name: 'Rôle de Biceps brachial' })).toHaveValue(
      'primary',
    )
    await dialog.getByRole('button', { name: 'Créer l’exercice' }).click()

    // L'exercice personnel apparaît avec sa portée et son muscle.
    const newRow = page.getByRole('row').filter({ hasText: 'Curl EZ E2E' })
    await expect(newRow).toBeVisible()
    await expect(newRow.getByText('Personnel')).toBeVisible()
    await expect(newRow.getByText('Biceps brachial')).toBeVisible()

    await harvestRefresh(page, DEMO_ATHLETE)
  })

  test('entraînements : création, constructeur (ajout, réordonnancement souris + clavier), sauvegarde', async ({
    page,
  }) => {
    await seedSession(page, DEMO_ATHLETE)
    await page.goto('/app/workouts')
    await dismissConsentModal(page)

    // État vide de départ.
    await expect(page.getByText('Aucun entraînement pour le moment')).toBeVisible()

    // Création : le plan démarre vide et s'ouvre directement dans le constructeur.
    // Deux boutons portent ce libellé (en-tête + CTA d'état vide) : on vise l'en-tête.
    await page.getByRole('button', { name: 'Nouvel entraînement' }).first().click()
    const dialog = page.getByRole('dialog')
    await dialog.getByLabel('Nom de l’entraînement').fill('Push E2E F08')
    await dialog.getByRole('button', { name: 'Créer l’entraînement' }).click()

    const builder = page.getByText('Constructeur d’entraînement')
    await expect(builder).toBeVisible()

    // Ajout de deux exercices depuis la bibliothèque (recherche + sélecteur).
    const librarySearch = page.getByLabel('Rechercher dans la bibliothèque')
    await librarySearch.fill('Bench Press')
    await page.getByLabel('Ajouter un exercice').click()
    await page.getByRole('option', { name: 'Bench Press' }).click()
    await librarySearch.fill('Deadlift')
    await page.getByLabel('Ajouter un exercice').click()
    // exact : « Romanian Deadlift » contient « deadlift ».
    await page.getByRole('option', { name: 'Deadlift', exact: true }).click()

    // Les toasts sonner sont des <li> (dans un <ol> porté au body) : on scope
    // donc les lignes sur le libellé ARIA de la liste du constructeur.
    const items = page.getByRole('list', { name: 'Exercices du plan' }).getByRole('listitem')
    await expect(items).toHaveCount(2)
    await expect(items.first()).toContainText('Bench Press')
    await expect(items.nth(1)).toContainText('Deadlift')

    // Réordonnancement à la SOURIS : glisser « Bench Press » sous « Deadlift ».
    const benchHandle = page.getByRole('button', { name: /Réordonner Bench Press/ })
    const deadliftRow = items.nth(1)
    await benchHandle.hover()
    await page.mouse.down()
    // Déplacements intermédiaires : dnd-kit suit les pointermove du PointerSensor.
    const start = (await benchHandle.boundingBox())!
    const target = (await deadliftRow.boundingBox())!
    for (let i = 1; i <= 8; i += 1) {
      await page.mouse.move(start.x + start.width / 2, start.y + ((target.y - start.y) * i) / 8)
    }
    await page.mouse.up()
    await expect(items.first()).toContainText('Deadlift')
    await expect(items.nth(1)).toContainText('Bench Press')

    // Réordonnancement au CLAVIER : saisir Deadlift (espace), descendre, relâcher.
    const deadliftHandle = page.getByRole('button', { name: /Réordonner Deadlift/ })
    await deadliftHandle.focus()
    await page.keyboard.press('Space')
    // Le capteur clavier dnd-kit s'attache de façon asynchrone : on attend que
    // le glissement soit réellement démarré (classe d'état) avant les flèches.
    await expect(items.nth(0)).toHaveClass(/z-10 border-ring/)
    await page.keyboard.press('ArrowDown')
    // La cible du dépôt n'est propagée dans l'état dnd-kit qu'au rendu suivant
    // (marque « ligne de destination ») : on l'attend avant de déposer, sinon
    // le relâchement lit une cible périmée et ne réordonne pas.
    await expect(items.nth(1)).toHaveClass(/border-ring\/50/)
    await page.keyboard.press('Space')
    await expect(items.first()).toContainText('Bench Press')
    await expect(items.nth(1)).toContainText('Deadlift')

    // Séries cibles modifiées, puis sauvegarde (PUT workouts/{id}/exercises/).
    await page.getByLabel('Séries cibles de Bench Press').fill('5')
    await page.getByRole('button', { name: 'Enregistrer', exact: true }).click()

    // Retour à la liste : le plan compte 2 exercices.
    const row = page.getByRole('row').filter({ hasText: 'Push E2E F08' })
    await expect(row).toBeVisible()
    await expect(row.getByText('2 exercice(s)')).toBeVisible()

    // Réouverture du constructeur : ordre et séries conservés côté backend.
    await row.getByRole('button', { name: 'Modifier' }).click()
    await expect(page.getByText('Constructeur d’entraînement')).toBeVisible()
    const savedItems = page.getByRole('list', { name: 'Exercices du plan' }).getByRole('listitem')
    await expect(savedItems.first()).toContainText('Bench Press')
    await expect(savedItems.nth(1)).toContainText('Deadlift')
    await expect(page.getByLabel('Séries cibles de Bench Press')).toHaveValue('5')

    await harvestRefresh(page, DEMO_ATHLETE)
  })
})
// --- Captures des écrans F08 ----------------------------------------------------
interface CaptureRoute {
  name: string
  path: string
  /** Contenu réel attendu AVANT capture : évite de photographier un squelette. */
  waitText: string
}

// Capteurs : le backend ne supprime JAMAIS une ligne (retrait logique audité,
// `DELETE → status=retired`) ; les runs E2E successifs laissent donc des lignes
// « Retiré » qui s'accumulent. On capture la vue filtrée « Actif » pour rester
// déterministe d'un run à l'autre (le filtre par statut est une fonction F08).
// Côté sportif : après le cycle ci-dessus, deux capteurs actifs (démo + E2E), la
// bibliothèque globale + un exercice personnel, et un entraînement à 2 exercices.
const ATHLETE_PAGES: readonly CaptureRoute[] = [
  { name: 'app-devices', path: '/app/devices?status=active', waitText: 'EMG-DEMO-0001' },
  { name: 'app-exercises', path: '/app/exercises', waitText: 'Bench Press' },
  { name: 'app-workouts', path: '/app/workouts', waitText: 'Push E2E F08' },
]

// Côté coach : le capteur du sportif partagé (scope devices:read), la
// bibliothèque globale et ses propres entraînements (aucun en données démo).
// Le partenariat actuel expose EMG-DEMO-0002 (haltérophilie) au coach — la demo
// est multi-sportifs (F16) : le premier sportif n'est visible qu'en séances.
const COACH_PAGES: readonly CaptureRoute[] = [
  { name: 'coach-app-devices', path: '/app/devices?status=active', waitText: 'EMG-DEMO-0002' },
  { name: 'coach-app-exercises', path: '/app/exercises', waitText: 'Bench Press' },
  {
    name: 'coach-app-workouts',
    path: '/app/workouts',
    waitText: 'Aucun entraînement pour le moment',
  },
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
  await dismissConsentModal(page)
  // Chaque écran a un h1 (PageHeader de la coque).
  await expect(page.getByRole('heading', { level: 1 }).first()).toBeVisible()
  // Le contenu réel doit être chargé (et non un squelette) avant la capture.
  await expect(page.getByText(route.waitText)).toBeVisible()

  mkdirSync(OUT_DIR, { recursive: true })
  const file = join(OUT_DIR, `f08-${prefix}-${route.name}-${viewport.name}-${colorScheme}.png`)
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
  test(`axe capteurs/exercices/entraînements ${colorScheme} (sportif + coach)`, async ({
    page,
  }) => {
    // 6 navigations complètes (restore de session à chaque fois) + analyse axe :
    // au-delà du timeout de test de 30 s configuré dans playwright.config.ts.
    test.setTimeout(120_000)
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
        await dismissConsentModal(page)
        await expect(page.getByRole('heading', { level: 1 }).first()).toBeVisible()
        const violations = await axeViolations(page, colorScheme === 'dark')
        expect(violations, `axe ${account.email} / ${route.name} (${colorScheme})`).toEqual([])
      }
    }

    await harvestRefresh(page, DEMO_COACH)
  })
}
