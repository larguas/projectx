import AxeBuilder from '@axe-core/playwright'
import { expect, test, type Page } from '@playwright/test'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

// F17 (G1/3) : assistant d'import CSV — parcours complet contre le VRAI backend
// (dépôt → correspondance → envoi → suivi → séance analysée), captures desktop
// 1440 px / mobile 390 px, thème clair et sombre, fichiers dans `.dev/screenshots/`.
const OUT_DIR = join('.dev', 'screenshots')
const API = 'http://127.0.0.1:8000'

const VIEWPORTS = [
  { name: 'desktop', width: 1440, height: 900 },
  { name: 'mobile', width: 390, height: 844 },
] as const

// Compte de démonstration (make demo-data), e-mail vérifié.
const DEMO_ATHLETE = { email: 'athlete@demo.local', password: 'Demo-Sportif-2026' }
// Libellé d'affichage réel (le backend renseigne `display_name` pour tous les
// profils visibles) ; le compte importe pour lui-même.
const ATHLETE_DEMO = 'Awa Sportive'

type DemoAccount = { email: string; password: string }

// Le login est throttlé (10/min/IP) : un refresh token mis en cache pour la durée
// du run de fichier (les tests d'un même fichier sont séquentiels) et récolté
// après chaque test (rotation + blacklist côté backend).
let cachedRefresh: string | null = null

async function getRefreshToken(account: DemoAccount): Promise<string> {
  if (cachedRefresh) return cachedRefresh
  const deadline = Date.now() + 120_000
  for (;;) {
    const response = await fetch(`${API}/api/v1/auth/login/`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(account),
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
async function harvestRefresh(page: Page): Promise<void> {
  const current = await page.evaluate(() => window.localStorage.getItem('emg.auth.refresh'))
  if (current) cachedRefresh = current
}

// Chaque chargement de page fait tourner le refresh token (rotation + blacklist) :
// on récolte donc le jeton le plus frais APRÈS chaque test, sinon les tests
// suivants seederaient un jeton déjà invalidé et retomberaient sur /login.
test.afterEach(async ({ page }) => {
  await harvestRefresh(page)
})

// --- Nettoyage best-effort (G3/3) -------------------------------------------------
// Les séances créées par les imports de ce fichier sont terminées, et la chaîne
// complete_session → finalisation → analyse crée automatiquement un run d'analyse.
// L'API refuse (409 `has_analysis_runs`) de supprimer une séance tant qu'elle porte
// un run : les runs sont donc d'abord supprimés individuellement
// (`DELETE /api/v1/analytics/{run_id}/`), puis la séance. Les erreurs 4xx sont
// tolérées : le nettoyage best-effort ne doit jamais faire échouer le run E2E.
const RUN_START_MS = Date.now()

test.afterAll(async () => {
  if (!cachedRefresh) return
  let access: string | null = null
  try {
    const refreshed = await fetch(`${API}/api/v1/auth/refresh/`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ refresh: cachedRefresh }),
    })
    if (refreshed.ok) access = ((await refreshed.json()) as { access: string }).access
  } catch {
    // Backend injoignable en fin de run : rien à nettoyer.
  }
  if (!access) return

  const headers = { Authorization: `Bearer ${access}` }
  const list = await fetch(
    `${API}/api/v1/sessions/?status=completed&sort_by=created_at&order=desc&page_size=200`,
    { headers },
  )
  if (!list.ok) return // Best-effort : on n'échoue jamais le run pour ça.

  const body = (await list.json()) as {
    results: Array<{ id: string; source: 'mobile' | 'pc' | 'import'; created_at: string }>
  }
  // Seules les séances d'import créées pendant ce run de fichier (marge horloge).
  const cutoff = RUN_START_MS - 60_000
  for (const session of body.results) {
    if (session.source !== 'import' || Date.parse(session.created_at) < cutoff) continue

    // 1. Supprimer les runs d'analyse rattachés (la séance ne se supprime pas
    //    tant qu'elle en porte un).
    try {
      const runs = await fetch(`${API}/api/v1/sessions/${session.id}/analytics/runs/`, {
        headers,
      })
      if (runs.ok) {
        const runList = (await runs.json()) as Array<{ id: string }>
        for (const run of runList) {
          const delRun = await fetch(`${API}/api/v1/analytics/${run.id}/`, {
            method: 'DELETE',
            headers,
          })
          if (!delRun.ok) {
            console.warn(`F17 nettoyage : DELETE run ${run.id} → HTTP ${delRun.status}`)
          }
        }
      }
    } catch {
      // Nettoyage best-effort : une erreur de liste de runs ne doit pas
      // empêcher la tentative de suppression de la séance.
    }

    // 2. Supprimer la séance (signaux bruts + répertoire compris).
    const deleted = await fetch(`${API}/api/v1/sessions/${session.id}/`, {
      method: 'DELETE',
      headers,
    })
    if (!deleted.ok) {
      console.warn(`F17 nettoyage : DELETE ${session.id} → HTTP ${deleted.status}`)
    }
  }
})

// Échantillonnage et origine des CSV déterministes : timestamps ISO-8601 UTC à
// intervalle médian exact de 1/sample_rate (pas d'avertissement d'intervalle).
const SAMPLE_RATE = 500
const BASE_MS = Date.UTC(2026, 10, 24, 9, 0, 0)

/** Timestamp ISO-8601 UTC de l'échantillon n°i. */
function sampleIso(i: number): string {
  return new Date(BASE_MS + Math.round((i / SAMPLE_RATE) * 1000)).toISOString()
}

/** Ligne de signal déterministe (2 canaux EMG plausibles, µV) : modulation lente + rapide. */
function signalRow(i: number): string {
  const t = i / SAMPLE_RATE
  const flexor = 60 + 45 * Math.sin(2 * Math.PI * 7 * t) + 25 * Math.sin(2 * Math.PI * 53 * t + 1.3)
  const extensor =
    -40 + 35 * Math.sin(2 * Math.PI * 9 * t + 0.7) + 20 * Math.sin(2 * Math.PI * 41 * t)
  return `${sampleIso(i)},${flexor.toFixed(2)},${extensor.toFixed(2)}`
}

/**
 * CSV d'exemple déterministe : 10 s à 500 Hz (5 000 échantillons/canal), deux
 * canaux. Assez long pour les fenêtres de 250 ms de l'analyse.
 */
function buildSampleCsv(): string {
  const lines = ['timestamp,emg_flexor,emg_extensor']
  for (let i = 0; i < 10 * SAMPLE_RATE; i += 1) lines.push(signalRow(i))
  return `${lines.join('\n')}\n`
}

/** CSV corrompu : en-tête valide + 2 lignes rejetées (non numérique, tronquée). */
function buildInvalidCsv(): string {
  const lines = ['timestamp,emg_flexor,emg_extensor']
  for (let i = 0; i < 2_500; i += 1) {
    if (i === 1_000)
      lines.push(`${sampleIso(i)},abc123,-5.5`) // valeur non numérique
    else if (i === 1_200)
      lines.push(`${sampleIso(i)},12.7`) // ligne tronquée (colonne manquante)
    else lines.push(signalRow(i))
  }
  return `${lines.join('\n')}\n`
}

/** Gros fichier : ~50 000 lignes × 2 canaux (100 s à 500 Hz), généré en mémoire. */
function buildLargeCsv(): string {
  const lines = ['timestamp,emg_flexor,emg_extensor']
  for (let i = 0; i < 50_000; i += 1) lines.push(signalRow(i))
  return `${lines.join('\n')}\n`
}

const SAMPLE_CSV_PATH = join(tmpdir(), 'f17-sample.csv')

test.beforeAll(() => {
  writeFileSync(SAMPLE_CSV_PATH, buildSampleCsv(), 'utf8')
})

// --- Parcours fonctionnel -------------------------------------------------------
test.describe('Import CSV (F17) — parcours contre le vrai backend', () => {
  test("CSV d'exemple : import complet → séance analysée avec indicateurs", async ({ page }) => {
    // Worker : parsing + ingestion par lots + finalisation + analyse de
    // 5 000 échantillons × 2 canaux — bien au-delà du timeout de 30 s.
    test.setTimeout(240_000)
    await seedSession(page, DEMO_ATHLETE)
    await page.goto('/app/imports')
    await expect(page.getByRole('heading', { level: 1 }).first()).toHaveText('Import CSV')

    // Étape 1 — fichier. L'input est sr-only : setInputFiles ne demande pas la
    // visibilité (la voie clavier équivalente est le bouton « Choisir un fichier »).
    await page.setInputFiles('input[type="file"]', SAMPLE_CSV_PATH)
    await expect(page.getByText('Fichier sélectionné : f17-sample.csv')).toBeVisible()
    await expect(page.getByText('Aperçu (premières lignes)')).toBeVisible()

    await page.getByRole('button', { name: 'Continuer' }).click()

    // Étape 2 — correspondance : canaux pré-remplis (1, 2), fréquence + unités à
    // renseigner, type de signal déjà positionné sur EMG brut.
    await expect(page.getByText('Colonne horodatage détectée : timestamp')).toBeVisible()
    await expect(page.locator('#import-channel-0')).toHaveValue('1')
    await expect(page.locator('#import-channel-1')).toHaveValue('2')

    // Sportif requis : le compte de démo importe pour lui-même.
    await page.getByLabel('Sportif', { exact: true }).click()
    await page.getByRole('option', { name: ATHLETE_DEMO }).click()

    await page.fill('#import-sample-rate', '500')
    await page.fill('#import-units', 'µV')

    // Pas de placement déclaré : le badge explicatif est affiché (règle de contenu).
    await expect(page.getByText('placement non déclaré')).toBeVisible()

    await page.getByRole('button', { name: 'Continuer' }).click()

    // Étape 3 — envoi & suivi : multipart accepté (202), puis sondage du job.
    await page.getByRole('button', { name: 'Envoyer' }).click()
    await expect(page.getByText('Terminé', { exact: true })).toBeVisible({ timeout: 180_000 })
    await expect(page.getByText('Lignes totales')).toBeVisible()

    // La séance créée est rattachée à l'import (source « Import » dans les
    // métadonnées) et analysée : la chaîne complete_session → finalisation →
    // analyse crée le run automatiquement (worker ~1 s), ses indicateurs
    // apparaissent donc sans action, dans l'onglet « Analyse ».
    await page.getByRole('link', { name: 'Voir la séance créée' }).click()
    await expect(page).toHaveURL(/\/app\/sessions\/[0-9a-f-]{36}$/)
    await expect(page.getByText('Import', { exact: true })).toBeVisible()
    await page.getByRole('tab', { name: 'Analyse' }).click()
    await expect(page.getByText('RMS').first()).toBeVisible({ timeout: 120_000 })
  })
})

// --- Cas limites (G3/3) : erreurs par ligne, gros fichier, extension refusée ----
// Les fichiers sont générés EN MÉMOIRE (Buffer + setInputFiles) : rien sur
// disque, donc aucun nettoyage ; la découverte reste API-only comme au-dessus.
test.describe('Import CSV (F17) — cas limites contre le vrai backend', () => {
  /** Étapes 2→3 de l'assistant : correspondance pré-remplie + sportif démo. */
  async function fillMappingAndSubmit(page: Page): Promise<void> {
    await page.getByRole('button', { name: 'Continuer' }).click()
    // Canaux pré-remplis (1, 2) ; sportif requis : le compte de démo importe pour lui-même.
    await expect(page.locator('#import-channel-0')).toHaveValue('1')
    await page.getByLabel('Sportif', { exact: true }).click()
    await page.getByRole('option', { name: ATHLETE_DEMO }).click()
    await page.fill('#import-sample-rate', '500')
    await page.fill('#import-units', 'µV')
    await page.getByRole('button', { name: 'Continuer' }).click()
  }

  test('CSV corrompu : job terminé avec erreurs par ligne + rapport d’erreurs téléchargeable', async ({
    page,
  }) => {
    // Worker : parsing + ingestion + finalisation + analyse — même ordre de
    // grandeur que le parcours complet (G1).
    test.setTimeout(240_000)
    await seedSession(page, DEMO_ATHLETE)
    await page.goto('/app/imports')
    await expect(page.getByRole('heading', { level: 1 }).first()).toHaveText('Import CSV')

    // Fichier corrompu en mémoire : en-tête valide + quelques lignes rejetées.
    await page.setInputFiles('input[type="file"]', {
      name: 'f17-invalid.csv',
      mimeType: 'text/csv',
      buffer: Buffer.from(buildInvalidCsv(), 'utf8'),
    })
    await expect(page.getByText('Fichier sélectionné : f17-invalid.csv')).toBeVisible()

    await fillMappingAndSubmit(page)

    // Envoi : le job aboutit « Terminé » malgré les lignes rejetées.
    await page.getByRole('button', { name: 'Envoyer' }).click()
    await expect(page.getByText('Terminé', { exact: true })).toBeVisible({ timeout: 180_000 })

    // Les erreurs par ligne sont visibles dans le suivi (nombre > 0, pas « — »).
    const lineErrors = page.getByText('Erreurs par ligne', { exact: true }).locator('xpath=../dd')
    await expect(lineErrors).not.toHaveText('—')
    expect(
      Number(await lineErrors.textContent()),
      'erreurs par ligne attendues > 0',
    ).toBeGreaterThan(0)

    // Téléchargement réel du rapport d'erreurs : CSV `line,column,value,reason`.
    const [download] = await Promise.all([
      page.waitForEvent('download'),
      page.getByRole('button', { name: 'Télécharger le rapport d’erreurs' }).click(),
    ])
    expect(download.suggestedFilename()).toMatch(/^import-errors-[0-9a-f-]{36}\.csv$/)
    const savedPath = join(tmpdir(), 'f17-import-errors.csv')
    await download.saveAs(savedPath)
    const content = readFileSync(savedPath, 'utf8')
    expect(content.split(/\r?\n/)[0]).toBe('line,column,value,reason')
    // Les deux lignes corrompues sont consignées avec leur raison.
    expect(content).toContain('abc123')
    expect(content).toContain('valeur non numérique')
    expect(content).toContain('nombre de colonnes incohérent')
  })

  test('gros fichier : ~50 000 lignes × 2 canaux → job terminé, séance créée', async ({ page }) => {
    // Worker : streaming + ingestion par lots (~10 blocs) + finalisation — le
    // import le plus long de la suite E2E.
    test.setTimeout(300_000)
    await seedSession(page, DEMO_ATHLETE)
    await page.goto('/app/imports')
    await expect(page.getByRole('heading', { level: 1 }).first()).toHaveText('Import CSV')

    // Fichier d'environ 2,5 Mo généré EN MÉMOIRE (Buffer, rien sur disque).
    await page.setInputFiles('input[type="file"]', {
      name: 'f17-large.csv',
      mimeType: 'text/csv',
      buffer: Buffer.from(buildLargeCsv(), 'utf8'),
    })
    await expect(page.getByText('Fichier sélectionné : f17-large.csv')).toBeVisible()

    await fillMappingAndSubmit(page)

    await page.getByRole('button', { name: 'Envoyer' }).click()
    await expect(page.getByText('Terminé', { exact: true })).toBeVisible({ timeout: 240_000 })

    // La séance existe et est rattachée à l'import.
    await page.getByRole('link', { name: 'Voir la séance créée' }).click()
    await expect(page).toHaveURL(/\/app\/sessions\/[0-9a-f-]{36}$/)
  })

  test('extension refusée en local : erreur lisible, aucun job créé', async ({ page }) => {
    await seedSession(page, DEMO_ATHLETE)
    // Aucun POST /imports/ ne doit partir : la validation est locale (Zod + i18n).
    const importPosts: string[] = []
    page.on('request', (request) => {
      if (request.method() === 'POST' && request.url().includes('/api/v1/imports/')) {
        importPosts.push(request.url())
      }
    })

    await page.goto('/app/imports')
    await expect(page.getByRole('heading', { level: 1 }).first()).toHaveText('Import CSV')

    // Un .txt : refusé avant tout envoi (la spec de format impose l'extension .csv).
    await page.setInputFiles('input[type="file"]', {
      name: 'notes.txt',
      mimeType: 'text/plain',
      buffer: Buffer.from(
        'timestamp,emg_flexor,emg_extensor\n2026-11-24T09:00:00Z,1.0,2.0\n',
        'utf8',
      ),
    })

    // Erreur lisible affichée (i18n), pas de fichier sélectionné, pas d'envoi possible.
    await expect(page.getByText("L'extension doit être .csv.", { exact: true })).toBeVisible()
    await expect(page.getByText('Fichier sélectionné : notes.txt')).toHaveCount(0)
    await expect(page.getByRole('button', { name: 'Continuer' })).toBeDisabled()
    expect(importPosts, 'aucun POST /imports/ ne doit partir').toEqual([])
  })
})

// --- Captures des écrans F17 -----------------------------------------------------
interface CaptureState {
  name: string
  /** Étape de l'assistant à atteindre avant la capture (1 = fichier, 2 = correspondance). */
  step: 1 | 2
}

const WIZARD_STATES: readonly CaptureState[] = [
  { name: 'imports-file', step: 1 },
  { name: 'imports-mapping', step: 2 },
]

async function captureWizardState(
  page: Page,
  state: CaptureState,
  viewport: (typeof VIEWPORTS)[number],
  colorScheme: 'light' | 'dark',
): Promise<void> {
  await page.addInitScript((theme) => window.localStorage.setItem('theme', theme), colorScheme)
  await page.setViewportSize({ width: viewport.width, height: viewport.height })
  await page.emulateMedia({ colorScheme, reducedMotion: 'reduce' })

  await seedSession(page, DEMO_ATHLETE)
  await page.goto('/app/imports')
  // Le format est chargé : la zone de dépôt (et donc l'étape 1) est rendue.
  await expect(page.getByRole('heading', { level: 1 }).first()).toBeVisible()
  await expect(page.getByText('Glissez votre fichier CSV ici')).toBeVisible()

  if (state.step === 2) {
    await page.setInputFiles('input[type="file"]', SAMPLE_CSV_PATH)
    await expect(page.getByText('Fichier sélectionné : f17-sample.csv')).toBeVisible()
    await page.getByRole('button', { name: 'Continuer' }).click()
    // Les listes d'options sont chargées (sélecteurs activés, squelettes partis).
    await expect(page.getByText('Correspondance des colonnes')).toBeVisible()
    await expect(page.locator('#import-athlete')).toBeEnabled()
  }

  mkdirSync(OUT_DIR, { recursive: true })
  const file = join(OUT_DIR, `f17-${state.name}-${viewport.name}-${colorScheme}.png`)
  await page.screenshot({ path: file, fullPage: true })
}

for (const viewport of VIEWPORTS) {
  for (const colorScheme of ['light', 'dark'] as const) {
    for (const state of WIZARD_STATES) {
      test(`capture ${state.name} / ${viewport.name} / ${colorScheme}`, async ({ page }) => {
        await captureWizardState(page, state, viewport, colorScheme)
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
  test(`axe import CSV ${colorScheme}`, async ({ page }) => {
    await page.addInitScript((theme) => window.localStorage.setItem('theme', theme), colorScheme)
    await page.emulateMedia({ colorScheme, reducedMotion: 'reduce' })
    await seedSession(page, DEMO_ATHLETE)

    for (const state of WIZARD_STATES) {
      await page.goto('/app/imports')
      await expect(page.getByText('Glissez votre fichier CSV ici')).toBeVisible()
      if (state.step === 2) {
        await page.setInputFiles('input[type="file"]', SAMPLE_CSV_PATH)
        await expect(page.getByText('Fichier sélectionné : f17-sample.csv')).toBeVisible()
        await page.getByRole('button', { name: 'Continuer' }).click()
        await expect(page.getByText('Correspondance des colonnes')).toBeVisible()
      }
      const violations = await axeViolations(page, colorScheme === 'dark')
      expect(violations, `axe ${state.name} (${colorScheme})`).toEqual([])
    }
  })
}
