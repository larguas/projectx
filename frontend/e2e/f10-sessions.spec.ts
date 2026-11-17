import AxeBuilder from '@axe-core/playwright'
import { expect, test, type Page } from '@playwright/test'
import { mkdirSync } from 'node:fs'
import { join } from 'node:path'

// F10 : séances — liste et détail contre le VRAI backend. Le seed de démo ne
// crée pas de séance pour le sportif démo : le spec en crée quatre à marqueurs
// `notes` stables (les séances sont permanentes — pas de DELETE sur
// /sessions/ — et chaque run les retrouve et les réutilise) :
//   A  entraînement + placement          → actions d'état (démarrer puis
//      terminer) et CRUD des annotations (ajout, édition, suppression) ;
//   B  entraînement sans placement       → annulation, badge « Non déclaré »,
//      annotations bloquées sur séance annulée ;
//   C  calibration MVC + placement       → détail de la calibration,
//      annotations bloquées tant que la séance n'est pas démarrée (la séance
//      reste volontairement « créée » d'un run à l'autre) ;
//   D  entraînement, canaux manuels      → résumé avec canaux déclarés à la
//      main et avertissement « placement non déclaré ».
// Les actions d'état sont irréversibles : les tests A et B s'adaptent à l'état
// laissé par le run précédent (créée → parcours complet ; état final →
// vérification). Un cinquième marqueur (« E2E F10 UI ») porte la séance créée
// via le dialogue « Nouvelle séance ». Captures desktop 1440 px / mobile 390
// px, thème clair et sombre.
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

// Setup dédié F10 à NOM FIXE (même motif que le figé de F09) : réutilisé d'un
// run à l'autre ; il sera figé après le premier run (séances A et C rattachées)
// et le spec ne le modifie jamais.
const SETUP_F10_NAME = 'E2E F10 SETUP'

// Marqueurs `notes` stables des séances E2E (voir en-tête du fichier).
const MARKER_A = 'E2E F10 A'
const MARKER_B = 'E2E F10 B'
const MARKER_C = 'E2E F10 C'
const MARKER_D = 'E2E F10 D'
const MARKER_UI = 'E2E F10 UI'

// Horodatage : textes d'annotation uniques par run (supprimés en fin de test,
// mais si un run précédent a échoué après création, l'ancien texte ne doit pas
// gêner la localisation des lignes du run courant).
const STAMP = Date.now()

// Références des données de démo + séances du run, résolues dans le beforeAll.
const refs: {
  athleteId: string | null
  bicepsId: string | null
  deviceId: string | null
  setupId: string | null
  sessionIdA: string | null
  sessionIdB: string | null
  sessionIdC: string | null
  sessionIdD: string | null
  sessionUid: string | null
} = {
  athleteId: null,
  bicepsId: null,
  deviceId: null,
  setupId: null,
  sessionIdA: null,
  sessionIdB: null,
  sessionIdC: null,
  sessionIdD: null,
  sessionUid: null,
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
    throw new Error(`f10 : login ${account.email} HTTP ${response.status}`)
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

/** Refresh → access du compte courant (met le cache à jour pour la suite). */
async function accessToken(account: DemoAccount): Promise<string> {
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
  method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE',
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

/** Toutes les séances visibles par le compte (suit la pagination du backend). */
async function listAllSessions(token: string): Promise<Array<Record<string, unknown>>> {
  const rows: Array<Record<string, unknown>> = []
  let url: string | null = '/api/v1/sessions/?page_size=100&page=1'
  while (url !== null) {
    const page = await apiFetch(token, 'GET', url)
    if (page.status !== 200) throw new Error(`listAllSessions : HTTP ${page.status}`)
    rows.push(...(page.body.results as Array<Record<string, unknown>>))
    url = (page.body.next ?? null) as string | null
  }
  return rows
}

/**
 * Séances avec leur `notes` : le sérialiseur de LISTE ne l'expose pas (écart à
 * signaler côté backend), seule la ressource détail la renvoie. On parcourt la
 * liste puis on charge chaque détail — indispensable à la recherche par
 * marqueur idempotent.
 */
async function listSessionsWithNotes(token: string): Promise<Array<Record<string, unknown>>> {
  const rows = await listAllSessions(token)
  return Promise.all(
    rows.map(async (row) => {
      const detail = await apiFetch(token, 'GET', `/api/v1/sessions/${String(row.id)}/`)
      return detail.status === 200 ? detail.body : row
    }),
  )
}

/**
 * Séance idempotente : si une séance porte déjà le marqueur dans `notes`, elle
 * est réutilisée ; sinon elle est créée. Les séances étant permanentes, c'est
 * le seul moyen de garder un jeu de données stable entre les runs.
 */
async function ensureSession(
  token: string,
  existing: Array<Record<string, unknown>>,
  marker: string,
  body: Record<string, unknown>,
): Promise<Record<string, unknown>> {
  const found = existing.find((row) => typeof row.notes === 'string' && row.notes.includes(marker))
  if (found !== undefined) return found
  const created = await apiFetch(token, 'POST', '/api/v1/sessions/', body)
  expect(created.status).toBe(201)
  return created.body
}

// TOUT le fichier (parcours + captures + axe) vit dans un seul bloc SERIAL :
// le beforeAll de seed s'exécute alors exactement une fois sur un unique
// worker (les actions d'état étant irréversibles, les tests dépendent aussi de
// l'ordre), et `refs` est peuplé pour tous les tests du fichier. En mode
// serial, un échec en cascade passe les suivants en skip — assumé : la suite
// est étatique par construction.
test.describe('F10 : séances (vrai backend)', () => {
  test.describe.configure({ mode: 'serial' })

  test.beforeAll(async () => {
    const access = await accessToken(DEMO_ATHLETE)

    // Sportif démo = propre profil (seul athlète avec une e-mail).
    const athletes = await apiFetch(access, 'GET', '/api/v1/athletes/?page_size=200')
    expect(athletes.status).toBe(200)
    const self = (athletes.body.results as Array<Record<string, unknown>>).find(
      (row) => row.email === DEMO_ATHLETE.email,
    )
    expect(self?.id).toBeTruthy()
    refs.athleteId = String(self!.id)

    // Biceps brachial : muscle des canaux manuels de la séance D.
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

    // Setup dédié F10 (nom fixe, réutilisé entre runs ; figé après le 1er run —
    // séances A et C rattachées — et jamais modifié par la suite).
    const setups = await apiFetch(
      access,
      'GET',
      `/api/v1/athletes/${refs.athleteId}/setups/current/?page_size=100`,
    )
    expect(setups.status).toBe(200)
    const existingSetup = (setups.body.results as Array<Record<string, unknown>>).find(
      (row) => row.name === SETUP_F10_NAME,
    )
    if (existingSetup !== undefined) {
      refs.setupId = String(existingSetup.id)
    } else {
      const created = await apiFetch(access, 'POST', '/api/v1/setups/', {
        name: SETUP_F10_NAME,
        athlete: refs.athleteId,
      })
      expect(created.status).toBe(201)
      refs.setupId = String(created.body.id)
      const channels = await apiFetch(access, 'PUT', `/api/v1/setups/${refs.setupId}/channels/`, {
        channels: [
          { device: refs.deviceId, channel_id: 1, muscle: refs.bicepsId, side: 'left' },
          { device: refs.deviceId, channel_id: 2, muscle: refs.bicepsId, side: 'right' },
        ],
      })
      expect(channels.status).toBe(200)
    }

    // Séances A–D : création idempotente via les marqueurs `notes` (détails —
    // la liste ne renvoie pas `notes`).
    const all = await listSessionsWithNotes(access)
    refs.sessionIdA = String(
      (
        await ensureSession(access, all, MARKER_A, {
          athlete: refs.athleteId,
          session_type: 'training',
          setup: refs.setupId,
          notes: MARKER_A,
        })
      ).id,
    )
    refs.sessionIdB = String(
      (
        await ensureSession(access, all, MARKER_B, {
          athlete: refs.athleteId,
          session_type: 'training',
          notes: MARKER_B,
        })
      ).id,
    )
    // Ordre de création important : l'endpoint « suggested-setup » renvoie le
    // placement de la DERNIÈRE séance du sportif. C (avec placement) est donc
    // créée en dernier pour que la bannière « même placement que la dernière
    // fois ? » soit systématiquement proposée dans le test de création.
    refs.sessionIdD = String(
      (
        await ensureSession(access, all, MARKER_D, {
          athlete: refs.athleteId,
          session_type: 'training',
          channels: [
            { device: refs.deviceId, channel_id: 1, muscle: refs.bicepsId, side: 'left' },
            { device: refs.deviceId, channel_id: 2, muscle: refs.bicepsId, side: 'right' },
          ],
          notes: MARKER_D,
        })
      ).id,
    )
    refs.sessionIdC = String(
      (
        await ensureSession(access, all, MARKER_C, {
          athlete: refs.athleteId,
          session_type: 'calibration',
          setup: refs.setupId,
          calibration_type: 'mvc',
          notes: MARKER_C,
        })
      ).id,
    )
    // Séance créée via le dialogue (test dédié) : détectée par son marqueur.
    const uiSession = all.find(
      (row) => typeof row.notes === 'string' && row.notes.includes(MARKER_UI),
    )
    refs.sessionUid = uiSession !== undefined ? String(uiSession.id) : null

    console.log(
      `[f10] séances A=${refs.sessionIdA.slice(0, 8)} B=${refs.sessionIdB?.slice(0, 8)} ` +
        `C=${refs.sessionIdC?.slice(0, 8)} D=${refs.sessionIdD?.slice(0, 8)} UI=${refs.sessionUid ?? '—'}`,
    )
  })

  test.describe('parcours fonctionnels', () => {
    test('liste : lignes, filtres et compte', async ({ page }) => {
      await seedSession(page, DEMO_ATHLETE)
      await page.goto('/app/sessions')

      await expect(page.getByRole('heading', { name: 'Séances' })).toBeVisible()
      // Le bouton de planification est toujours visible ; le backend reste
      // l'autorité sur les droits (403 géré dans le dialogue).
      await expect(page.getByRole('button', { name: 'Nouvelle séance' })).toBeVisible()

      // Tableau desktop : en-têtes de colonnes et lignes des séances du run.
      await expect(page.getByRole('columnheader', { name: 'Statut' })).toBeVisible()
      // Le placement s'affiche en texte dans sa colonne (seule la 1re cellule
      // est un lien sur desktop — sur mobile, c'est toute la carte qui l'est).
      const setupRows = page.getByRole('row').filter({ hasText: SETUP_F10_NAME })
      await expect(setupRows.first()).toBeVisible()
      // Compte total (aria-live) au format « N séances ».
      await expect(page.getByTestId('sessions-count')).toContainText(/\d+ séance/)

      // Filtre « type = calibration » : seule la séance C porte ce placement.
      await page.locator('#session-filter-type').click()
      await page.getByRole('option', { name: 'Calibration' }).click()
      await expect(page).toHaveURL(/type=calibration/)
      await expect(setupRows).toHaveCount(1)

      // Réinitialisation : retour à la liste complète.
      await page.getByRole('button', { name: 'Réinitialiser les filtres' }).click()
      await expect(page).not.toHaveURL(/type=calibration/)
      await expect(setupRows.first()).toBeVisible()

      await harvestRefresh(page, DEMO_ATHLETE)
    })

    test('détail A : résumé, actions d’état et annotations', async ({ page }) => {
      // Le jeton d'accès est obtenu AVANT la seed : le backend tourne le refresh
      // (et le blackliste) à chaque restauration. Un appel après la seed
      // invaliderait le jeton posé dans localStorage → redirection « Connexion ».
      const access = await accessToken(DEMO_ATHLETE)
      await seedSession(page, DEMO_ATHLETE)
      const detail = await apiFetch(access, 'GET', `/api/v1/sessions/${refs.sessionIdA}/`)
      expect(detail.status).toBe(200)
      const initialStatus = String(detail.body.status)

      await page.goto(`/app/sessions/${refs.sessionIdA}`)

      // Résumé (onglet par défaut) : métadonnées, placement, appareils, canaux.
      await expect(page.getByRole('heading', { level: 1 }).first()).toBeVisible()
      await expect(page.getByText('Métadonnées')).toBeVisible()
      await expect(page.getByText(`${SETUP_F10_NAME} · v1`)).toBeVisible()
      await expect(page.getByRole('link', { name: 'Voir le placement' })).toBeVisible()
      // exact : les cellules du tableau de canaux contiennent « Capteur de démo — canal N ».
      await expect(page.getByText('Capteur de démo', { exact: true })).toBeVisible()
      const channels = page.locator('[data-testid="session-channels-table"]')
      await expect(channels.getByText('canal 1')).toBeVisible()
      await expect(channels.getByText('canal 2')).toBeVisible()

      // Onglets : l'URL porte le paramètre, l'onglet inactif n'est pas monté.
      await page.getByRole('tab', { name: 'Intégrité des données' }).click()
      await expect(page).toHaveURL(/tab=integrity/)
      await expect(page.getByText('Intégrité des données bientôt disponible')).toBeVisible()
      await page.getByRole('tab', { name: 'Résumé' }).click()
      await expect(page).not.toHaveURL(/tab=/)

      // Actions d'état : le parcours est irréversible, le test s'adapte à l'état
      // laissé par le run précédent (créée → complet ; terminée → vérification ;
      // enregistrement résiduel → clôture pour stabiliser les runs suivants).
      if (initialStatus === 'created') {
        await expect(page.getByText('Créée', { exact: true })).toBeVisible()
        await page.getByRole('button', { name: 'Démarrer' }).click()
        const startDialog = page.getByRole('dialog')
        await expect(
          startDialog.getByRole('heading', { name: 'Démarrer la séance ?' }),
        ).toBeVisible()
        await startDialog.getByRole('button', { name: 'Démarrer' }).click()
        await expect(page.getByText('Action effectuée.')).toBeVisible()
        await expect(page.getByText('Enregistrement', { exact: true })).toBeVisible()

        await page.getByRole('button', { name: 'Terminer' }).click()
        const completeDialog = page.getByRole('dialog')
        await expect(
          completeDialog.getByRole('heading', { name: 'Terminer la séance ?' }),
        ).toBeVisible()
        await completeDialog.getByRole('button', { name: 'Terminer' }).click()
      } else if (initialStatus === 'completed') {
        // Le parcours a déjà eu lieu lors d'un run précédent.
      } else {
        // État intermédiaire (run interrompu) : on clôt la séance.
        await page.getByRole('button', { name: 'Terminer' }).click()
        const completeDialog = page.getByRole('dialog')
        await completeDialog.getByRole('button', { name: 'Terminer' }).click()
      }
      await expect(page.getByText('Terminée', { exact: true })).toBeVisible()
      // Aucune action d'état sur une séance terminée.
      await expect(page.getByRole('button', { name: 'Démarrer' })).toHaveCount(0)
      await expect(page.getByRole('button', { name: 'Terminer' })).toHaveCount(0)
      await expect(page.getByRole('button', { name: 'Annuler la séance' })).toHaveCount(0)

      // Annotations : ajout → édition → suppression (autorisé après « Terminée »).
      await page.getByRole('tab', { name: 'Annotations' }).click()
      const annotText = `E2E F10 annot ${STAMP}`
      await page.locator('#annotation-offset').fill('5000')
      await page.locator('#annotation-text').fill(annotText)
      await page.getByRole('button', { name: 'Enregistrer' }).click()
      await expect(page.getByText('Annotation enregistrée.')).toBeVisible()
      const row = page.getByRole('listitem').filter({ hasText: annotText })
      await expect(row).toBeVisible()
      await expect(row).toContainText('Note')
      // 5000 ms → « 00:05 » (format mm:ss de formatOffsetMs).
      await expect(row).toContainText('00:05')

      // Édition : le dialogue pré-remplit les valeurs (IDs `edit-*` dédiés).
      await row.getByRole('button', { name: 'Modifier l’annotation' }).click()
      const editDialog = page.getByRole('dialog').filter({ hasText: 'Modifier l’annotation' })
      await expect(editDialog).toBeVisible()
      await editDialog.locator('#edit-annotation-text').fill(`${annotText} (édité)`)
      await editDialog.getByRole('button', { name: 'Enregistrer' }).click()
      const editedRow = page.getByRole('listitem').filter({ hasText: `${annotText} (édité)` })
      await expect(editedRow).toBeVisible()

      // Suppression : confirmation, la ligne disparaît.
      await editedRow.getByRole('button', { name: 'Supprimer l’annotation ?' }).click()
      const deleteDialog = page.getByRole('dialog').filter({ hasText: 'Supprimer l’annotation ?' })
      await deleteDialog.getByRole('button', { name: 'Supprimer' }).click()
      await expect(page.getByText('Annotation supprimée.')).toBeVisible()
      await expect(editedRow).toHaveCount(0)

      await harvestRefresh(page, DEMO_ATHLETE)
    })

    test('détail B : annulation et annotations bloquées', async ({ page }) => {
      // Jeton d'accès avant la seed (rotation + blacklist du refresh — voir test A).
      const access = await accessToken(DEMO_ATHLETE)
      await seedSession(page, DEMO_ATHLETE)
      const detail = await apiFetch(access, 'GET', `/api/v1/sessions/${refs.sessionIdB}/`)
      expect(detail.status).toBe(200)
      const initialStatus = String(detail.body.status)

      await page.goto(`/app/sessions/${refs.sessionIdB}`)

      // Résumé : placement non déclaré (badge + explication), aucun canal.
      await expect(page.getByText('Non déclaré', { exact: true })).toBeVisible()
      await expect(
        page.getByText(
          'Cette séance a été créée sans placement déclaré : les analyses comparatives seront limitées.',
        ),
      ).toBeVisible()
      await expect(page.getByText('Aucun canal déclaré.')).toBeVisible()

      if (initialStatus === 'created') {
        // Annulation définitive avec confirmation (irréversible — un seul run
        // l'exécute, les suivants vérifient l'état final).
        await page.getByRole('button', { name: 'Annuler la séance' }).click()
        const cancelDialog = page.getByRole('dialog')
        await expect(
          cancelDialog.getByRole('heading', { name: 'Annuler la séance ?' }),
        ).toBeVisible()
        await cancelDialog.getByRole('button', { name: 'Annuler la séance' }).click()
        await expect(page.getByText('Action effectuée.')).toBeVisible()
      }
      await expect(page.getByText('Annulée', { exact: true })).toBeVisible()
      // Aucune action d'état sur une séance annulée.
      await expect(page.getByRole('button', { name: 'Démarrer' })).toHaveCount(0)
      await expect(page.getByRole('button', { name: 'Annuler la séance' })).toHaveCount(0)

      // Annotations bloquées : bannière explicative, pas de formulaire.
      await page.getByRole('tab', { name: 'Annotations' }).click()
      await expect(page.getByText('Une séance annulée ne peut plus être annotée.')).toBeVisible()
      await expect(page.locator('#annotation-text')).toHaveCount(0)

      await harvestRefresh(page, DEMO_ATHLETE)
    })

    test('détail C : calibration et annotations bloquées avant démarrage', async ({ page }) => {
      await seedSession(page, DEMO_ATHLETE)
      await page.goto(`/app/sessions/${refs.sessionIdC}`)

      // Résumé : type calibration + référence MVC, placement utilisé.
      await expect(page.getByText('Métadonnées')).toBeVisible()
      await expect(page.getByText('Référence MVC (contraction max.)')).toBeVisible()
      await expect(page.getByText(`${SETUP_F10_NAME} · v1`)).toBeVisible()

      // La séance reste volontairement « créée » d'un run à l'autre : les
      // annotations y sont bloquées tant que l'enregistrement n'a pas démarré.
      await expect(page.getByText('Créée', { exact: true })).toBeVisible()
      await page.getByRole('tab', { name: 'Annotations' }).click()
      await expect(
        page.getByText('Les annotations seront possibles une fois l’enregistrement démarré.'),
      ).toBeVisible()
      await expect(page.locator('#annotation-text')).toHaveCount(0)

      await harvestRefresh(page, DEMO_ATHLETE)
    })

    test('détail D : canaux manuels sans placement', async ({ page }) => {
      await seedSession(page, DEMO_ATHLETE)
      await page.goto(`/app/sessions/${refs.sessionIdD}`)

      // Résumé : avertissement « placement non déclaré » + canaux déclarés à la main.
      await expect(page.getByText('Non déclaré', { exact: true })).toBeVisible()
      const channels = page.locator('[data-testid="session-channels-table"]')
      await expect(channels.getByText('Capteur de démo — canal 1')).toBeVisible()
      await expect(channels.getByText('canal 2')).toBeVisible()

      await harvestRefresh(page, DEMO_ATHLETE)
    })

    test('nouvelle séance : dialogue de création', async ({ page }) => {
      // Jeton d'accès avant la seed : le chargement de l'app tourne le refresh,
      // un `accessToken` après navigation utiliserait un jeton déjà blacklisté.
      const access = await accessToken(DEMO_ATHLETE)
      await seedSession(page, DEMO_ATHLETE)
      await page.goto('/app/sessions')
      await expect(page.getByRole('heading', { name: 'Séances' })).toBeVisible()

      await page.getByRole('button', { name: 'Nouvelle séance' }).click()
      const dialog = page.getByRole('dialog')
      await expect(dialog).toBeVisible()
      await expect(dialog.getByRole('heading', { name: 'Nouvelle séance', level: 2 })).toBeVisible()

      if (refs.sessionUid !== null) {
        // La séance existe déjà (run précédent) : on vérifie le formulaire et on ferme.
        await expect(dialog.locator('#session-create-athlete')).toBeVisible()
        // Deux boutons « Fermer » dans le dialogue (annulation du formulaire +
        // icône de fermeture) : cibler celui du formulaire.
        await dialog.locator('form').getByRole('button', { name: 'Fermer' }).click()
        await expect(dialog).toHaveCount(0)
      } else {
        // Total affiché (aria-live) avant création : la pagination rend le
        // comptage des lignes fragile, le total backend lui est stable.
        const countBefore = /(\d+) séance/.exec(
          await page.getByTestId('sessions-count').innerText(),
        )?.[1]
        expect(countBefore).toBeTruthy()

        // Sportif : le profil du compte (libellé = sport, ici « cyclisme »).
        await dialog.locator('#session-create-athlete').click()
        await page.getByRole('option', { name: 'cyclisme' }).click()

        // Type entraînement → pas de type de calibration ; placement via la
        // suggestion « même placement que la dernière fois ».
        await dialog.locator('#session-create-type-training').check()
        await expect(dialog.getByText('Même placement que la dernière fois ?')).toBeVisible()
        await dialog.getByRole('button', { name: 'Utiliser ce placement' }).click()
        await expect(dialog.locator('#session-create-setup')).toContainText(SETUP_F10_NAME)

        // Avec un placement, les canaux sont copiés : pas d'éditeur manuel.
        await expect(dialog.getByText('Canaux — déclaration manuelle')).toHaveCount(0)

        // Notes = marqueur stable (la séance est permanente et retrouvée par là).
        await dialog.locator('#session-create-notes').fill(MARKER_UI)
        await dialog.getByRole('button', { name: 'Créer la séance' }).click()

        await expect(page.getByText('Séance créée.')).toBeVisible()
        await expect(dialog).toHaveCount(0)
        // La liste est rafraîchie : le total passe de N à N+1.
        await expect
          .poll(async () => {
            const m = /(\d+) séance/.exec(await page.getByTestId('sessions-count').innerText())
            return m?.[1] ?? null
          })
          .toBe(String(Number(countBefore) + 1))

        // Marqueur vérifié via les détails (la liste ne renvoie pas `notes`).
        const all = await listSessionsWithNotes(access)
        const created = all.find(
          (row) => typeof row.notes === 'string' && row.notes.includes(MARKER_UI),
        )
        expect(created?.id).toBeTruthy()
        refs.sessionUid = String(created!.id)
      }

      await harvestRefresh(page, DEMO_ATHLETE)
    })

    test('coach : consultation en lecture seule', async ({ page }) => {
      await seedSession(page, DEMO_COACH)
      await page.goto('/app/sessions')

      // Le grant de lecture expose les séances du sportif.
      await expect(page.getByRole('heading', { name: 'Séances' })).toBeVisible()
      const setupRows = page.getByRole('row').filter({ hasText: SETUP_F10_NAME })
      await expect(setupRows.first()).toBeVisible()

      // Séance A (« terminée » après le test précédent) : les annotations y sont
      // autorisées, donc le coach voit la bannière lecture seule — sans actions
      // d'état (le backend reste l'autorité sur les droits).
      await page.goto(`/app/sessions/${refs.sessionIdA}`)
      await expect(page.getByRole('button', { name: 'Démarrer' })).toHaveCount(0)
      await expect(page.getByRole('button', { name: 'Annuler la séance' })).toHaveCount(0)
      await page.getByRole('tab', { name: 'Annotations' }).click()
      await expect(
        page.getByText(
          'Vous consultez cette séance en lecture seule (droit d’écriture non accordé).',
        ),
      ).toBeVisible()

      await harvestRefresh(page, DEMO_COACH)
    })
  })

  // --- Captures d’écran (desktop 1440 px / mobile 390 px, clair et sombre) ------
  type CaptureRoute = { name: string; path: () => string; waitText: string }

  const ATHLETE_PAGES: readonly CaptureRoute[] = [
    // Le nom du placement apparaît dans deux lignes : on attend le bouton
    // d'action, unique sur la page.
    { name: 'app-sessions', path: () => '/app/sessions', waitText: 'Nouvelle séance' },
    // Détail A : résumé complet (métadonnées, placement, appareils, canaux).
    {
      name: 'app-sessions-detail',
      path: () => `/app/sessions/${refs.sessionIdA}`,
      waitText: 'Métadonnées',
    },
    // Détail D : canaux déclarés à la main + avertissement « placement non déclaré ».
    {
      name: 'app-sessions-detail-channels',
      path: () => `/app/sessions/${refs.sessionIdD}`,
      waitText: 'Métadonnées',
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
    // Attendre la disparition de tous les squelettes : capture de l'état chargé.
    await expect(page.locator('[data-skeleton]')).toHaveCount(0)

    mkdirSync(OUT_DIR, { recursive: true })
    const file = join(OUT_DIR, `f10-${route.name}-${viewport.name}-${colorScheme}.png`)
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
    test(`axe séances ${colorScheme} (sportif)`, async ({ page }) => {
      // Navigations complètes + analyse axe : au-delà du timeout par défaut.
      test.setTimeout(180_000)
      await page.addInitScript((theme) => window.localStorage.setItem('theme', theme), colorScheme)
      await page.setViewportSize({ width: 1440, height: 900 })
      await page.emulateMedia({ colorScheme, reducedMotion: 'reduce' })

      await seedSession(page, DEMO_ATHLETE)
      for (const route of ATHLETE_PAGES) {
        await page.goto(route.path())
        await expect(page.getByRole('heading', { level: 1 }).first()).toBeVisible()
        await expect(page.getByText(route.waitText)).toBeVisible()
        const violations = await axeViolations(page, colorScheme === 'dark')
        expect(
          violations.map((v) => `${v.id} (${v.nodes.length})`),
          `axe ${route.name} (${colorScheme})`,
        ).toEqual([])
      }

      await harvestRefresh(page, DEMO_ATHLETE)
    })
  }
})
