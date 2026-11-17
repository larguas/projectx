import AxeBuilder from '@axe-core/playwright'
import { expect, test, type Page } from '@playwright/test'
import { mkdirSync } from 'node:fs'
import { join } from 'node:path'

// F09 : placements de capteurs et calibrations — parcours complet contre le VRAI
// backend avec les données de démonstration : liste des versions courantes +
// détail (canaux, historique des versions, guides de placement), assistant de
// création simple/détaillé, édition nom/notes, remplacement des canaux,
// « nouvelle version » (placement inchangé), comparaison de deux placements
// (niveaux fournis par le backend : approximate / identical), calibrations en
// état vide, setup figé par une séance (bandeau + actions d'édition masquées)
// et coach en lecture seule. Captures desktop 1440 px / mobile 390 px, thème
// clair et sombre.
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

// Noms UNIQUES par run (horodatage) pour les artefacts éphémères : pas de
// conflit entre runs, nettoyage best-effort en afterAll.
const STAMP = Date.now()
const SETUP_A_NAME = `E2E F09 A ${STAMP}` // simple, biceps G+D → même correspondance que le démo
const SETUP_B_NAME = `E2E F09 B ${STAMP}` // créé via l'UI (simple), canaux remplacés ensuite
const SETUP_C_NAME = `E2E F09 C ${STAMP}` // créé via l'UI (détaillé)

// Setup figé à NOM FIXE, réutilisé d'un run à l'autre : une séance rattachée
// est permanente (pas de DELETE sur /sessions/) et un setup utilisé ne peut
// plus jamais être supprimé — créer un setup figé par run polluerait la base
// sans limite. Le premier run le crée et le fige, les suivants le réutilisent.
const SETUP_FROZEN_NAME = 'E2E F09 FROZEN'

// Références des données de démo, résolues au début du run : les identifiants ne
// sont pas stables entre deux re-seeds (`make demo-data`).
const refs: {
  athleteId: string | null
  bicepsId: string | null
  deviceId: string | null
  demoSetupId: string | null
  setupAId: string | null
  setupAV2Id: string | null
  setupBId: string | null
  setupCId: string | null
  frozenSetupId: string | null
  /** Le setup figé est-il déjà utilisé par une séance (run précédent) ? */
  frozenSetupUsed: boolean
} = {
  athleteId: null,
  bicepsId: null,
  deviceId: null,
  demoSetupId: null,
  setupAId: null,
  setupAV2Id: null,
  setupBId: null,
  setupCId: null,
  frozenSetupId: null,
  frozenSetupUsed: false,
}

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

/** Appel API brut avec jeton d'accès (fixtures du run, pas le client généré). */
async function apiFetch(
  token: string,
  method: 'GET' | 'POST' | 'PUT' | 'DELETE',
  path: string,
  body?: unknown,
): Promise<{ status: number; body: Record<string, unknown> }> {
  const url = path.startsWith('http') ? path : `${API}${path}`
  const response = await fetch(url, {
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
    // Corps vide (204) : rien à parser.
  }
  return { status: response.status, body: parsed }
}

/** Toutes les versions courantes d'un sportif (suit la pagination par défaut du backend). */
async function listCurrentSetups(
  token: string,
  athleteId: string,
): Promise<Array<Record<string, unknown>>> {
  const rows: Array<Record<string, unknown>> = []
  let url: string | null = `/api/v1/athletes/${athleteId}/setups/current/?page=1`
  while (url !== null) {
    const page = await apiFetch(token, 'GET', url)
    if (page.status !== 200) throw new Error(`listCurrentSetups : HTTP ${page.status}`)
    rows.push(...(page.body.results as Array<Record<string, unknown>>))
    url = (page.body.next ?? null) as string | null
  }
  return rows
}

/**
 * Nettoyage best-effort des artefacts E2E des runs précédents. Seuls les setups
 * NON utilisés sont supprimables (leurs séances n'ont pas de DELETE) : pour
 * chaque version courante nommée `E2E F09*` (hors setup figé réutilisé), on
 * remonte la lignée `parent` puis on supprime du plus récent au plus ancien —
 * un refus (setup figé, calibrations, version plus récente) interrompt la
 * chaîne sans faire échouer le run.
 */
async function sweepStaleE2ESetups(token: string, athleteId: string): Promise<number> {
  const rows = await listCurrentSetups(token, athleteId)
  let removed = 0
  for (const row of rows) {
    if (typeof row.name !== 'string' || !row.name.startsWith('E2E F09')) continue
    if (row.name === SETUP_FROZEN_NAME) continue

    // Remonte la lignée `parent` (v2 → v1), au plus 5 versions : un setup qui
    // porte des enfants ne peut pas être supprimé (PROTECT sur `parent`).
    const chain: string[] = []
    let cursor: Record<string, unknown> | null = row
    for (let depth = 0; cursor !== null && depth < 5; depth += 1) {
      if (cursor.is_used === true) break // figé : conservé avec ses ancêtres
      chain.push(String(cursor.id))
      const parentId = cursor.parent
      if (parentId === null || parentId === undefined) break
      const detail = await apiFetch(token, 'GET', `/api/v1/setups/${parentId}/`)
      cursor = detail.status === 200 ? detail.body : null
    }

    for (const id of chain) {
      const deleted = await apiFetch(token, 'DELETE', `/api/v1/setups/${id}/`)
      if (deleted.status !== 204) break
      removed += 1
    }
  }
  return removed
}

/** Refresh → access du sportif démo (met le cache à jour pour la suite). */
async function athleteAccess(): Promise<string> {
  const refresh = await getRefreshToken(DEMO_ATHLETE)
  const response = await fetch(`${API}/api/v1/auth/refresh/`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ refresh }),
  })
  if (!response.ok) throw new Error(`athleteAccess : refresh HTTP ${response.status}`)
  const { access, refresh: rotated } = (await response.json()) as {
    access: string
    refresh: string
  }
  refreshCache[DEMO_ATHLETE.email] = rotated
  return access
}

// Hooks en fin de fichier (et non dans le describe) : les captures et l'axe sont
// des tests de niveau fichier, or un beforeAll imbriqué dans un describe ne
// s'exécute que pour les tests de ce describe — les captures auraient vu `refs`
// à null (`?setup=null` → 404). En fin de fichier, ils couvrent tout le fichier.

test.beforeAll(async () => {
  const access = await athleteAccess()

  // Sportif démo = propre profil (seul athlète avec une e-mail).
  const athletes = await apiFetch(access, 'GET', '/api/v1/athletes/?page_size=200')
  expect(athletes.status).toBe(200)
  const self = (athletes.body.results as Array<Record<string, unknown>>).find(
    (row) => row.email === DEMO_ATHLETE.email,
  )
  expect(self?.id).toBeTruthy()
  refs.athleteId = String(self!.id)

  // Biceps brachial : le muscle du placement démo (guide de placement fourni).
  const muscles = await apiFetch(access, 'GET', '/api/v1/muscles/?page_size=100')
  expect(muscles.status).toBe(200)
  const biceps = (muscles.body.results as Array<Record<string, unknown>>).find(
    (row) => row.code === 'biceps_brachii',
  )
  expect(biceps?.id).toBeTruthy()
  refs.bicepsId = String(biceps!.id)

  // Capteur de démo (numéro de série fixe du seed).
  const devices = await apiFetch(access, 'GET', '/api/v1/devices/?page_size=20')
  expect(devices.status).toBe(200)
  const demoDevice = (devices.body.results as Array<Record<string, unknown>>).find(
    (row) => row.serial_number === 'EMG-DEMO-0001',
  )
  expect(demoDevice?.id).toBeTruthy()
  refs.deviceId = String(demoDevice!.id)

  // Placement de démonstration : version courante du sportif démo.
  const setups = await apiFetch(access, 'GET', `/api/v1/athletes/${refs.athleteId}/setups/current/`)
  expect(setups.status).toBe(200)
  const demoSetup = (setups.body.results as Array<Record<string, unknown>>).find(
    (row) => row.name === 'Placement démo',
  )
  expect(demoSetup?.id).toBeTruthy()
  refs.demoSetupId = String(demoSetup!.id)

  // Nettoyage des artefacts E2E des runs précédents (best-effort) : sans lui,
  // la liste des versions courantes grossit à chaque run et les sélecteurs de
  // comparaison deviennent fragiles.
  const removed = await sweepStaleE2ESetups(access, refs.athleteId)
  console.log(`[f09] nettoyage : ${removed} ancien(s) setup(s) E2E supprimé(s)`)

  // Setup figé à nom fixe (voir SETUP_FROZEN_NAME) : existant → réutilisation ;
  // sinon création + canaux, la séance de figement sera posée par le test.
  const currentRows = await listCurrentSetups(access, refs.athleteId)
  const frozenRow = currentRows.find((row) => row.name === SETUP_FROZEN_NAME)
  if (frozenRow !== undefined) {
    refs.frozenSetupId = String(frozenRow.id)
    refs.frozenSetupUsed = frozenRow.is_used === true
  } else {
    const created = await apiFetch(access, 'POST', '/api/v1/setups/', {
      name: SETUP_FROZEN_NAME,
      athlete: refs.athleteId,
    })
    expect(created.status).toBe(201)
    refs.frozenSetupId = String(created.body.id)
    const channels = await apiFetch(
      access,
      'PUT',
      `/api/v1/setups/${refs.frozenSetupId}/channels/`,
      {
        channels: [{ device: refs.deviceId, channel_id: 1, muscle: refs.bicepsId, side: 'left' }],
      },
    )
    expect(channels.status).toBe(200)
    refs.frozenSetupUsed = false
  }

  // SETUP A via l'API : simple, biceps gauche + droit sur le capteur démo —
  // même correspondance muscle/côté que le placement démo (le backend doit
  // répondre `approximate` à la comparaison, les deux étant en mode simple).
  const created = await apiFetch(access, 'POST', '/api/v1/setups/', {
    name: SETUP_A_NAME,
    athlete: refs.athleteId,
  })
  expect(created.status).toBe(201)
  refs.setupAId = String(created.body.id)
  const channels = await apiFetch(access, 'PUT', `/api/v1/setups/${refs.setupAId}/channels/`, {
    channels: [
      { device: refs.deviceId, channel_id: 1, muscle: refs.bicepsId, side: 'left' },
      { device: refs.deviceId, channel_id: 2, muscle: refs.bicepsId, side: 'right' },
    ],
  })
  expect(channels.status).toBe(200)
})

test.afterAll(async () => {
  // Best-effort : supprime les artefacts non figés du run (le setup figé à nom
  // fixe et sa séance sont permanents — pas de DELETE sur /sessions/). L'ordre
  // compte : la version enfant (v2) avant son parent (PROTECT sur `parent`).
  try {
    const access = await athleteAccess()
    for (const id of [refs.setupAV2Id, refs.setupAId, refs.setupBId, refs.setupCId]) {
      if (id !== null) await apiFetch(access, 'DELETE', `/api/v1/setups/${id}/`)
    }
  } catch {
    // Le nettoyage ne doit pas faire échouer le run.
  }
})

test.describe('F09 : placements de capteurs et calibrations (vrai backend)', () => {
  test('liste et détail du placement démo (canaux, historique, guide)', async ({ page }) => {
    await seedSession(page, DEMO_ATHLETE)
    await page.goto('/app/setups')

    await expect(page.getByRole('heading', { name: 'Placements de capteurs' })).toBeVisible()
    // Droits d'écriture sur le propre profil : bouton de création visible.
    await expect(page.getByRole('button', { name: 'Nouveau placement' })).toBeVisible()

    const row = page.getByRole('link').filter({ hasText: 'Placement démo' })
    await expect(row).toBeVisible()
    await expect(row.getByText('Version 1')).toBeVisible()
    await expect(row.getByText('Simple')).toBeVisible()
    await expect(row.getByText('2 canal(s)')).toBeVisible()

    // Détail via `?setup=` : canaux du placement démo (biceps gauche et droit).
    await row.click()
    await expect(page).toHaveURL(/setup=/)
    await expect(page.getByRole('heading', { name: 'Placement démo' })).toBeVisible()

    const channels = page.getByRole('region', { name: 'Canaux du placement' })
    await expect(channels.getByText('Biceps brachial')).toHaveCount(2)
    await expect(channels.getByText('Gauche')).toBeVisible()
    await expect(channels.getByText('Droite')).toBeVisible()
    await expect(channels.getByText('Canal 1')).toBeVisible()
    await expect(channels.getByText('Canal 2')).toBeVisible()

    // Historique des versions : v1 seule, marquée « Courante ».
    const lineage = page.getByRole('region', { name: 'Historique des versions' })
    await expect(lineage.getByRole('button', { name: /Version 1/ })).toContainText('Courante')

    // Guide de placement du biceps (texte + référence SENIAM, fournis par le backend).
    const guides = page.getByRole('region', { name: 'Guides de placement' })
    await expect(guides.getByText('Placement des électrodes – Biceps brachial')).toBeVisible()
    await expect(guides.getByText(/SENIAM/)).toBeVisible()

    await harvestRefresh(page, DEMO_ATHLETE)
  })

  test('assistant de création : placement simple (un canal)', async ({ page }) => {
    await seedSession(page, DEMO_ATHLETE)
    await page.goto('/app/setups')
    await expect(page.getByRole('link').filter({ hasText: 'Placement démo' })).toBeVisible()

    await page.getByRole('button', { name: 'Nouveau placement' }).click()
    const dialog = page.getByRole('dialog')
    await dialog.getByLabel('Nom du placement').fill(SETUP_B_NAME)
    // Le niveau reste « Simple » (défaut) : muscle et côté uniquement.

    // Ligne de canal : capteur, numéro, muscle, côté. Les sélecteurs sont
    // restreints à la section « Canal 1 » : les radios de niveau portent des
    // libellés contenant « Muscle » / « Côté » (collision en strict mode).
    const channelRow = dialog.getByRole('region', { name: 'Canal 1' })
    await channelRow.getByLabel('Capteur').click()
    await page.getByRole('option', { name: 'Capteur de démo' }).click()
    await channelRow.getByLabel('Numéro de canal').fill('1')
    await channelRow.getByLabel('Muscle').click()
    await page.getByRole('option', { name: 'Biceps brachial' }).click()
    // Le guide compact du muscle apparaît sous la ligne.
    await expect(dialog.getByText('Guide de placement')).toBeVisible()
    await channelRow.getByLabel('Côté').click()
    await page.getByRole('option', { name: 'Gauche' }).click()

    await dialog.getByRole('button', { name: 'Créer le placement' }).click()
    await expect(page.getByText('Placement créé.')).toBeVisible()

    const row = page.getByRole('link').filter({ hasText: SETUP_B_NAME })
    await expect(row).toBeVisible()
    await expect(row.getByText('Simple')).toBeVisible()
    await expect(row.getByText('1 canal(s)')).toBeVisible()

    // ID capturé depuis l'URL du lien pour le test de remplacement des canaux.
    const href = await row.getAttribute('href')
    refs.setupBId = new URL(href ?? '', API).searchParams.get('setup')
    expect(refs.setupBId).toBeTruthy()

    await harvestRefresh(page, DEMO_ATHLETE)
  })

  test('assistant de création : placement détaillé (distance, préparation cutanée)', async ({
    page,
  }) => {
    await seedSession(page, DEMO_ATHLETE)
    await page.goto('/app/setups')
    await expect(page.getByRole('link').filter({ hasText: 'Placement démo' })).toBeVisible()

    await page.getByRole('button', { name: 'Nouveau placement' }).click()
    const dialog = page.getByRole('dialog')
    await dialog.getByLabel('Nom du placement').fill(SETUP_C_NAME)

    // Niveau « Détaillé » : les champs de position apparaissent sur la ligne.
    await page.getByRole('radio', { name: /Détaillé/ }).check()

    // Sélecteurs restreints à la section « Canal 1 » (collision en strict mode
    // avec les radios de niveau, voir test simple).
    const channelRow = dialog.getByRole('region', { name: 'Canal 1' })
    await channelRow.getByLabel('Capteur').click()
    await page.getByRole('option', { name: 'Capteur de démo' }).click()
    await channelRow.getByLabel('Numéro de canal').fill('1')
    await channelRow.getByLabel('Muscle').click()
    await page.getByRole('option', { name: 'Biceps brachial' }).click()
    await channelRow.getByLabel('Côté').click()
    await page.getByRole('option', { name: 'Gauche' }).click()

    await channelRow.getByLabel('Note de position').fill('Ventre musculaire, axe du muscle')
    await channelRow.getByLabel('Distance inter-électrodes (mm)').fill('20')
    await page.getByRole('checkbox', { name: 'Préparation cutanée faite' }).check()

    await dialog.getByRole('button', { name: 'Créer le placement' }).click()
    await expect(page.getByText('Placement créé.')).toBeVisible()

    const row = page.getByRole('link').filter({ hasText: SETUP_C_NAME })
    await expect(row).toBeVisible()
    await expect(row.getByText('Détaillé')).toBeVisible()
    await expect(row.getByText('1 canal(s)')).toBeVisible()

    // ID capturé depuis l'URL du lien pour le nettoyage en afterAll (le
    // placement n'est plus figé : la séance porte sur le setup à nom fixe).
    const href = await row.getAttribute('href')
    refs.setupCId = new URL(href ?? '', API).searchParams.get('setup')
    expect(refs.setupCId).toBeTruthy()

    await harvestRefresh(page, DEMO_ATHLETE)
  })

  test('détail : édition des notes (seuls nom et notes sont modifiables)', async ({ page }) => {
    await seedSession(page, DEMO_ATHLETE)
    await page.goto(`/app/setups?setup=${refs.setupAId}`)
    await expect(page.getByRole('heading', { name: SETUP_A_NAME })).toBeVisible()

    await page.getByRole('button', { name: 'Modifier' }).click()
    const dialog = page.getByRole('dialog')
    // Nom pré-rempli (inchangé), notes modifiées.
    await expect(dialog.getByLabel('Nom du placement')).toHaveValue(SETUP_A_NAME)
    await dialog.getByLabel('Notes (optionnelles)').fill('Notes E2E F09')
    await dialog.getByRole('button', { name: 'Enregistrer' }).click()

    await expect(page.getByText('Placement mis à jour.')).toBeVisible()
    // Les notes s'affichent dans le détail.
    await expect(page.getByText('Notes E2E F09')).toBeVisible()

    await harvestRefresh(page, DEMO_ATHLETE)
  })

  test('détail : remplacement des canaux (liste complète envoyée)', async ({ page }) => {
    await seedSession(page, DEMO_ATHLETE)
    await page.goto(`/app/setups?setup=${refs.setupBId}`)
    await expect(page.getByRole('heading', { name: SETUP_B_NAME })).toBeVisible()

    await page.getByRole('button', { name: 'Canaux' }).click()
    const dialog = page.getByRole('dialog')
    // La ligne existante est pré-remplie (biceps gauche sur le capteur démo).
    const row1 = dialog.getByRole('region', { name: 'Canal 1' })
    await expect(row1.getByLabel('Muscle')).toContainText('Biceps brachial')

    // Deuxième ligne : biceps droit, canal 2.
    await dialog.getByRole('button', { name: 'Ajouter un canal' }).click()
    const row2 = dialog.getByRole('region', { name: 'Canal 2' })
    await row2.getByLabel('Numéro de canal').fill('2')
    await row2.getByLabel('Muscle').click()
    await page.getByRole('option', { name: 'Biceps brachial' }).click()
    await row2.getByLabel('Côté').click()
    await page.getByRole('option', { name: 'Droite' }).click()

    await dialog.getByRole('button', { name: 'Enregistrer les canaux' }).click()
    await expect(page.getByText('Canaux mis à jour.')).toBeVisible()

    // Le détail affiche maintenant les deux canaux.
    const channels = page.getByRole('region', { name: 'Canaux du placement' })
    await expect(channels.getByText('Canal 1')).toBeVisible()
    await expect(channels.getByText('Canal 2')).toBeVisible()
    await expect(channels.getByText('Droite')).toBeVisible()

    await harvestRefresh(page, DEMO_ATHLETE)
  })

  test('détail : nouvelle version (« placement inchangé »)', async ({ page }) => {
    await seedSession(page, DEMO_ATHLETE)
    await page.goto(`/app/setups?setup=${refs.setupAId}`)
    await expect(page.getByRole('heading', { name: SETUP_A_NAME })).toBeVisible()

    // Historique : v1 seule et courante avant création.
    const lineage = page.getByRole('region', { name: 'Historique des versions' })
    await expect(lineage.getByRole('button', { name: /Version 1/ })).toContainText('Courante')

    await page.getByRole('button', { name: 'Nouvelle version' }).click()
    const dialog = page.getByRole('dialog')
    // « Placement inchangé » : les calibrations sont rattachées à la nouvelle
    // version (comparaison v1/v2 → `identical` côté backend).
    await page.getByRole('checkbox', { name: /placement physique/ }).check()
    await dialog.getByRole('button', { name: 'Créer la version' }).click()

    await expect(page.getByText('Version 2 créée.')).toBeVisible()
    // Navigation vers le détail de la nouvelle version (v2 courante, v1 historique).
    await expect(page).toHaveURL(/setup=/)
    refs.setupAV2Id = new URL(page.url()).searchParams.get('setup')
    expect(refs.setupAV2Id).toBeTruthy()
    await expect(lineage.getByRole('button', { name: /Version 2/ })).toContainText('Courante')
    await expect(lineage.getByRole('button', { name: /Version 1/ })).not.toContainText('Courante')

    await harvestRefresh(page, DEMO_ATHLETE)
  })

  test('comparer : niveaux fournis par le backend (approximate, puis identical)', async ({
    page,
  }) => {
    await seedSession(page, DEMO_ATHLETE)
    await page.goto('/app/setups?view=compare')

    // A = E2E F09 A (v2), B = Placement démo : même correspondance muscle/côté,
    // les deux en mode simple → `approximate` (décidé par le backend).
    await page.getByLabel('Premier placement').click()
    await page.getByRole('option', { name: `${SETUP_A_NAME} — Version 2` }).click()
    await page.getByLabel('Deuxième placement').click()
    await page.getByRole('option', { name: 'Placement démo — Version 1' }).click()
    await expect(page.getByText('Approximative')).toBeVisible()
    // `exact` : le paragraphe d'aide de la vue contient aussi « raisons » et
    // getByText(string) est une sous-chaîne insensible à la casse (strict mode).
    await expect(page.getByText('Raisons', { exact: true })).toBeVisible()

    // Comparaison à soi-même : même version → `identical`.
    await page.getByLabel('Deuxième placement').click()
    await page.getByRole('option', { name: `${SETUP_A_NAME} — Version 2` }).click()
    await expect(page.getByText('Identique')).toBeVisible()

    await harvestRefresh(page, DEMO_ATHLETE)
  })

  test('calibrations : état vide (le module PC n’a pas encore produit de calibration)', async ({
    page,
  }) => {
    await seedSession(page, DEMO_ATHLETE)
    await page.goto('/app/setups?view=calibrations')

    // Explication du rattachement placement/calibration + état vide.
    await expect(page.getByRole('note')).toContainText('n’est valable que pour un placement précis')
    await expect(page.getByText('Aucune calibration')).toBeVisible()

    await harvestRefresh(page, DEMO_ATHLETE)
  })

  test('setup figé : séance via l’API → bandeau, actions d’édition masquées', async ({ page }) => {
    // Une séance d’entraînement rattachée au placement le fige (canaux copiés
    // depuis lui). Pas de DELETE sur les séances : le setup figé porte un nom
    // fixe et est réutilisé d’un run à l’autre — la séance n’est posée que le
    // premier run, les suivants retrouvent un setup déjà figé.
    const access = await athleteAccess()
    if (!refs.frozenSetupUsed) {
      const created = await apiFetch(access, 'POST', '/api/v1/sessions/', {
        athlete: refs.athleteId,
        session_type: 'training',
        setup: refs.frozenSetupId,
      })
      expect(created.status).toBe(201)
    }

    // La liste est paginée (taille par défaut du backend) : retrouver la page
    // du setup en suivant exactement les mêmes pages que l'application.
    let pageNum = 1
    for (;;) {
      const listPage = await apiFetch(
        access,
        'GET',
        `/api/v1/athletes/${refs.athleteId}/setups/current/?page=${pageNum}`,
      )
      expect(listPage.status).toBe(200)
      const onThisPage = (listPage.body.results as Array<{ id: string }>).some(
        (row) => row.id === refs.frozenSetupId,
      )
      if (onThisPage) break
      if (listPage.body.next === null) {
        throw new Error(`Setup ${refs.frozenSetupId} introuvable dans les versions courantes`)
      }
      pageNum += 1
    }

    await seedSession(page, DEMO_ATHLETE)
    await page.goto(`/app/setups?page=${pageNum}`)
    const row = page.getByRole('link').filter({ hasText: SETUP_FROZEN_NAME })
    // Badge « Figé » dans la liste.
    await expect(row.getByText('Figé')).toBeVisible()

    await row.click()
    await expect(page.getByRole('heading', { name: SETUP_FROZEN_NAME })).toBeVisible()
    await expect(
      page.getByText(
        'Ce placement est utilisé par une séance : il est figé. Toute modification crée une nouvelle version.',
      ),
    ).toBeVisible()
    // Pas d’actions d’édition ; « Nouvelle version » reste disponible (elle
    // fonctionne sur un setup figé).
    await expect(page.getByRole('button', { name: 'Modifier' })).toHaveCount(0)
    await expect(page.getByRole('button', { name: 'Canaux' })).toHaveCount(0)
    await expect(page.getByRole('button', { name: 'Nouvelle version' }).first()).toBeVisible()

    await harvestRefresh(page, DEMO_ATHLETE)
  })

  test('coach : accès en lecture seule (aucune action d’écriture)', async ({ page }) => {
    await seedSession(page, DEMO_COACH)
    await page.goto('/app/setups')

    // Aucun athlète actif : état vide dédié plutôt que squelette éternel.
    await expect(page.getByText('Aucun athlète sélectionné')).toBeVisible()
    await expect(page.getByRole('button', { name: 'Nouveau placement' })).toHaveCount(0)

    // Sélection du sportif démo dans la barre supérieure.
    await page.getByRole('button', { name: /Athlète actif/ }).click()
    await page.getByRole('menuitemradio', { name: /cyclisme/ }).click()

    const row = page.getByRole('link').filter({ hasText: 'Placement démo' })
    await expect(row).toBeVisible()
    // Lecture seule : pas de bouton de création.
    await expect(page.getByRole('button', { name: 'Nouveau placement' })).toHaveCount(0)

    // Détail lisible, mais aucune action d’écriture (grant sans setups:write).
    await row.click()
    await expect(page.getByRole('heading', { name: 'Placement démo' })).toBeVisible()
    // Deux canaux biceps (gauche + droit) : deux spans → compter, pas afficher
    // (strict mode), comme dans le test du placement démo.
    await expect(
      page.getByRole('region', { name: 'Canaux du placement' }).getByText('Biceps brachial'),
    ).toHaveCount(2)
    await expect(page.getByRole('button', { name: 'Modifier' })).toHaveCount(0)
    await expect(page.getByRole('button', { name: 'Canaux' })).toHaveCount(0)
    await expect(page.getByRole('button', { name: 'Nouvelle version' })).toHaveCount(0)

    await harvestRefresh(page, DEMO_COACH)
  })
})

// --- Captures d’écran (desktop 1440 px / mobile 390 px, clair et sombre) --------
type CaptureRoute = { name: string; path: () => string; waitText: string }

const ATHLETE_PAGES: readonly CaptureRoute[] = [
  { name: 'app-setups', path: () => '/app/setups', waitText: 'Placement démo' },
  // Détail du placement démo : canaux, historique des versions et guide.
  {
    name: 'app-setups-detail',
    path: () => `/app/setups?setup=${refs.demoSetupId}`,
    waitText: 'Guides de placement',
  },
]

async function captureRoute(
  page: Page,
  account: DemoAccount,
  route: CaptureRoute,
  viewport: (typeof VIEWPORTS)[number],
  colorScheme: 'light' | 'dark',
): Promise<void> {
  await page.addInitScript((theme) => window.localStorage.setItem('theme', theme), colorScheme)
  await page.setViewportSize({ width: viewport.width, height: viewport.height })
  await page.emulateMedia({ colorScheme, reducedMotion: 'reduce' })

  await seedSession(page, account)
  await page.goto(route.path())
  // Chaque écran a un h1 (PageHeader de la coque).
  await expect(page.getByRole('heading', { level: 1 }).first()).toBeVisible()
  // Le contenu réel doit être chargé (et non un squelette) avant la capture.
  await expect(page.getByText(route.waitText)).toBeVisible()
  // Les sections différées (historique des versions) se chargent après le
  // premier rendu : attendre la disparition de tous les squelettes pour une
  // capture de l'état chargé, pas d'un chargement à moitié fait.
  await expect(page.locator('[data-skeleton]')).toHaveCount(0)

  mkdirSync(OUT_DIR, { recursive: true })
  const file = join(OUT_DIR, `f09-${route.name}-${viewport.name}-${colorScheme}.png`)
  await page.screenshot({ path: file, fullPage: true })

  await harvestRefresh(page, account)
}

for (const viewport of VIEWPORTS) {
  for (const colorScheme of ['light', 'dark'] as const) {
    for (const route of ATHLETE_PAGES) {
      test(`capture ${route.name} / ${viewport.name} / ${colorScheme}`, async ({ page }) => {
        await captureRoute(page, DEMO_ATHLETE, route, viewport, colorScheme)
      })
    }
  }
}

// --- Accessibilité (axe) ---------------------------------------------------------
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
  test(`axe placements de capteurs ${colorScheme} (sportif)`, async ({ page }) => {
    // 2 navigations complètes (restore de session) + analyse axe : au-delà du
    // timeout de test de 30 s configuré dans playwright.config.ts.
    test.setTimeout(120_000)
    await page.addInitScript((theme) => window.localStorage.setItem('theme', theme), colorScheme)
    await page.setViewportSize({ width: 1440, height: 900 })
    await page.emulateMedia({ colorScheme, reducedMotion: 'reduce' })

    // `about:blank` bloque localStorage : on part d’abord sur l’origine de l’app.
    await page.goto('/')
    const refresh = await getRefreshToken(DEMO_ATHLETE)
    await page.evaluate((token) => window.localStorage.setItem('emg.auth.refresh', token), refresh)
    for (const route of ATHLETE_PAGES) {
      await page.goto(route.path())
      await expect(page.getByRole('heading', { level: 1 }).first()).toBeVisible()
      const violations = await axeViolations(page, colorScheme === 'dark')
      expect(
        violations.map((violation) => ({
          id: violation.id,
          nodes: violation.nodes.slice(0, 3).map((node) => node.target),
        })),
        `axe ${route.name} (${colorScheme})`,
      ).toEqual([])
    }

    await harvestRefresh(page, DEMO_ATHLETE)
  })
}
