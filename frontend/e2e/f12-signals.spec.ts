import AxeBuilder from '@axe-core/playwright'
import { expect, test, type Page, type Request } from '@playwright/test'
import { mkdirSync } from 'node:fs'
import { join } from 'node:path'

// F12 : onglet « Signaux » contre le VRAI backend (compte Camille Dubois, séance de
// démonstration analysée « Bench Press » — 2 canaux EMG ~120 s, run d'analyse réussi).
// Découverte dynamique dans beforeAll (aucun id en dur) : première séance `completed`
// dont `GET /sessions/{id}/analytics/` répond 200 ; sinon skip avec message clair.
//
// Écarts assumés par rapport au brief D (signalés dans le compte rendu) :
// - la valeur du paramètre d'URL est `?tab=signals` (liste TABS de SessionDetailPanel en
//   anglais), pas `?tab=signaux` comme l'écrit le brief (valeur inconnue → repli Résumé).
// - au chargement, une première requête part avec `max_points = 1000` (DEFAULT_MAX_POINTS,
//   avant que ResizeObserver ne remonte la largeur réelle) puis est remplacée par la
//   requête stabilisée à `round(largeur × 2)` clampée 100..4000 : les assertions portent
//   sur cette dernière.
// - le double-clic (reset) ne déclenche PAS de nouvelle requête dans les 30 s suivant le
//   chargement : la clé de cache initiale est encore fraîche (`staleTime` 30 s de
//   `createQueryClient`) → on vérifie le retour complet de l'état UI à la place.
const OUT_DIR = join('.dev', 'screenshots')
const API = 'http://127.0.0.1:8000'

const VIEWPORTS = [
  { name: 'desktop', width: 1440, height: 900 },
  { name: 'mobile', width: 390, height: 844 },
] as const

// Compte de démonstration (make demo-data), e-mail vérifié.
const DEMO_USER = { email: 'camille.dubois@example.com', password: 'larguas' }

/** Valeur du paramètre `?tab=` de l'onglet Signaux (liste TABS en anglais). */
const TAB_SIGNALS = 'signals'

/** Résolution basse de l'aperçu global (Minimap) : sert à écarter ces requêtes. */
const OVERVIEW_MAX_POINTS = 400

type WindowQuery = { startS: number | null; endS: number | null; maxPoints: number | null }

// Références des données, résolues dans le beforeAll.
const refs: {
  sessionId: string | null
  channelCount: number
  channelLabels: string[]
  dataStartS: number | null
  dataEndS: number | null
} = {
  sessionId: null,
  channelCount: 0,
  channelLabels: [],
  dataStartS: null,
  dataEndS: null,
}

// Le login est throttlé (10/min/IP) : un refresh token par compte, mis en cache
// pour la durée du run de fichier (les tests d'un même fichier sont séquentiels)
// et récolté après chaque test (rotation + blacklist côté backend).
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
    throw new Error(`f12 : login ${account.email} HTTP ${response.status}`)
  }
}

/**
 * Session pré-établie : refresh token posé dans localStorage avant tout chargement.
 * Le script est CONDITIONNEL : le backend fait tourner le refresh à chaque
 * restauration (rotation + blacklist), il ne faut donc jamais réécrire un jeton
 * plus frais déjà présent après une navigation au sein du même test.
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

/** Refresh → access du compte courant (met le cache à jour pour la suite). */
async function accessToken(account: { email: string; password: string }): Promise<string> {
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

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

/** Paramètres de fenêtre d'une requête `GET /sessions/{id}/signals/`. */
function parseWindowQuery(request: Request): WindowQuery {
  const params = new URL(request.url()).searchParams
  const num = (key: string): number | null => {
    const raw = params.get(key)
    if (raw === null) return null
    const value = Number(raw)
    return Number.isFinite(value) ? value : null
  }
  return { startS: num('start'), endS: num('end'), maxPoints: num('max_points') }
}

/** Requête de FENÊTRE (pas l'aperçu global, toujours `max_points = 400`). */
function isWindowRequest(request: Request, sessionId: string): boolean {
  if (!request.url().includes(`/api/v1/sessions/${sessionId}/signals/`)) return false
  return parseWindowQuery(request).maxPoints !== OVERVIEW_MAX_POINTS
}

/**
 * Attend la stabilisation des requêtes signals (aucune nouvelle pendant ~500 ms) :
 * la première requête (`max_points = 1000`, avant ResizeObserver) est remplacée par
 * la requête stabilisée à la largeur réelle du panneau.
 */
async function waitForRequestsToSettle(
  signalRequests: Request[],
  timeoutMs = 20_000,
): Promise<void> {
  const deadline = Date.now() + timeoutMs
  let lastCount = -1
  let stableSince = 0
  for (;;) {
    if (signalRequests.length !== lastCount) {
      lastCount = signalRequests.length
      stableSince = Date.now()
    } else if (stableSince > 0 && Date.now() - stableSince >= 500) {
      return
    }
    if (Date.now() > deadline) throw new Error('f12 : requêtes signals non stabilisées')
    await sleep(100)
  }
}

/** Dernière requête de fenêtre ayant obtenu une réponse 200 (celle qui a « gagné »). */
async function lastSettledWindowRequest(signalRequests: Request[]): Promise<{
  index: number
  request: Request
  query: WindowQuery
  body: Record<string, unknown>
} | null> {
  for (let i = signalRequests.length - 1; i >= 0; i -= 1) {
    const response = await signalRequests[i].response().catch(() => null)
    if (response === null || response.status() !== 200) continue
    return {
      index: i,
      request: signalRequests[i],
      query: parseWindowQuery(signalRequests[i]),
      body: (await response.json()) as Record<string, unknown>,
    }
  }
  return null
}

/** Attend une NOUVELLE requête de fenêtre (après `sinceIndex`) répondue 200 et vérifiée. */
async function waitForWindowRequest(
  signalRequests: Request[],
  sinceIndex: number,
  predicate: (query: WindowQuery) => boolean,
  timeoutMs = 15_000,
): Promise<{ index: number; query: WindowQuery }> {
  const deadline = Date.now() + timeoutMs
  for (;;) {
    for (let i = sinceIndex; i < signalRequests.length; i += 1) {
      const query = parseWindowQuery(signalRequests[i])
      if (!predicate(query)) continue
      const response = await signalRequests[i].response().catch(() => null)
      if (response !== null && response.status() === 200) return { index: i, query }
    }
    if (Date.now() > deadline) throw new Error('f12 : requête de fenêtre attendue non reçue')
    await sleep(100)
  }
}

test.describe('F12 : visualiseur de signaux (vrai backend)', () => {
  test.describe.configure({ mode: 'serial' })

  test.beforeAll(async () => {
    let access: string
    try {
      access = await accessToken(DEMO_USER)
    } catch {
      // Jeton éventuellement blacklisté/tourné par un run précédent : login frais.
      refreshCache[DEMO_USER.email] = null
      access = await accessToken(DEMO_USER)
    }

    // Séance analysée : première séance `completed` dont l'analyse répond 200.
    const all = await listAllSessions(access)
    let sessionId: string | null = null
    for (const row of all) {
      if (row.status !== 'completed') continue
      const analytics = await apiFetch(
        access,
        'GET',
        `/api/v1/sessions/${String(row.id)}/analytics/`,
      )
      if (analytics.status === 200) {
        sessionId = String(row.id)
        break
      }
    }
    refs.sessionId = sessionId

    // Libellés des canaux déclarés (muscle + côté, comme l'UI les compose).
    if (sessionId !== null) {
      const detail = await apiFetch(access, 'GET', `/api/v1/sessions/${sessionId}/`)
      expect(detail.status).toBe(200)
      const channels = Array.isArray(detail.body.channels)
        ? (detail.body.channels as Array<Record<string, unknown>>)
        : []
      refs.channelCount = channels.length
      refs.channelLabels = channels.map((channel) => {
        const muscle = (channel.muscle as Record<string, unknown> | undefined)?.name
        const name = typeof muscle === 'string' ? muscle : ''
        const side = typeof channel.side === 'string' ? channel.side : 'na'
        const sideFr = side === 'right' ? 'Droit' : side === 'left' ? 'Gauche' : null
        return sideFr !== null ? `${name} — ${sideFr}` : name
      })
    }

    // Étendue réelle des données EMG : la séance dure bien plus longtemps que les
    // signaux enregistrés — le test « zoom fluide » doit garder ses gestuelles dans
    // cette étendue, sinon le panneau bascule en « Données indisponibles ».
    if (sessionId !== null) {
      const signals = await apiFetch(
        access,
        'GET',
        `/api/v1/sessions/${sessionId}/signals/?max_points=${OVERVIEW_MAX_POINTS}`,
      )
      expect(signals.status).toBe(200)
      const streams = (signals.body.streams as Array<Record<string, unknown>> | undefined) ?? []
      let startS: number | null = null
      let endS: number | null = null
      for (const stream of streams) {
        for (const channel of stream.channels as Array<Record<string, unknown>>) {
          const cs = typeof channel.start_s === 'number' ? channel.start_s : null
          const ce = typeof channel.end_s === 'number' ? channel.end_s : null
          if (cs === null || ce === null) continue
          startS = startS === null ? cs : Math.min(startS, cs)
          endS = endS === null ? ce : Math.max(endS, ce)
        }
      }
      refs.dataStartS = startS
      refs.dataEndS = endS
    }

    console.log(
      `[f12] séance=${sessionId?.slice(0, 8) ?? 'aucune'} canaux=${refs.channelCount} ` +
        `donnée=[${refs.dataStartS}..${refs.dataEndS}]s`,
    )
  })

  /** Séance analysée introuvable → skip avec message clair (contrainte du brief). */
  function requireSession(): string {
    const id = refs.sessionId
    if (id === null) {
      test.skip(
        true,
        'F12 : aucune séance terminée avec run d’analyse — vérifier `make demo-data`.',
      )
      throw new Error('inatteignable : test.skip() a déjà interrompu le test')
    }
    return id
  }

  /** Chargement commun : onglet Signaux rendu (canvas + disparition des squelettes). */
  async function gotoSignalsTab(page: Page, sessionId: string): Promise<void> {
    await seedSession(page, DEMO_USER)
    await page.goto(`/app/sessions/${sessionId}?tab=${TAB_SIGNALS}`)
    // Timeout allongé : au premier chargement de l'onglet Signaux sur un serveur Vite
    // frais, l'optimisation dépendance `uplot` force un rechargement complet en cours
    // de navigation — le bootstrap reprend depuis le refresh token de localStorage.
    await expect(page.getByRole('heading', { level: 1 }).first()).toBeVisible({ timeout: 30_000 })
    await expect(page.locator('[data-signal-plot-canvas]').first()).toBeVisible({ timeout: 30_000 })
    // Contenu réel chargé (et non un squelette).
    await expect(page.locator('[data-skeleton]')).toHaveCount(0, { timeout: 30_000 })
  }

  test('rendu initial : panneaux par canal, résolution, plage et résumé accessible', async ({
    page,
  }) => {
    const sessionId = requireSession()
    await gotoSignalsTab(page, sessionId)

    // Un panneau (canvas uPlot) par canal déclaré.
    await expect(page.locator('[data-signal-plot-canvas]')).toHaveCount(refs.channelCount)

    // Titre de chaque canal : muscle + côté (h3, sous le h2 du panneau).
    for (const label of refs.channelLabels) {
      await expect(page.getByRole('heading', { level: 3, name: label })).toBeVisible()
    }

    // Indicateur de résolution : présent et cohérent (nombre de buckets dans les bornes app).
    const resolution = page.getByTestId('signals-resolution')
    await expect(resolution).toContainText('décimé')
    const match = (await resolution.textContent())?.match(/\((\d+) buckets\)/)
    expect(match, 'indicateur de résolution sans nombre de buckets').not.toBeNull()
    const buckets = Number(match![1])
    expect(buckets).toBeGreaterThan(0)
    expect(buckets).toBeLessThanOrEqual(4000)

    // Plage affichée : présente, au format `m:ss–m:ss · durée m:ss`.
    await expect(page.getByTestId('signals-range')).toHaveText(
      /^\d+:\d{2}–\d+:\d{2} · durée \d+:\d{2}$/,
    )

    // Résumé accessible (lecteur d'écran) : une entrée par canal, libellé muscle + côté.
    const summary = page.getByTestId('signals-summary')
    for (const label of refs.channelLabels) {
      await expect(summary).toContainText(label)
    }
    await expect(summary).toContainText('minimum')
    await expect(summary).toContainText('maximum')

    // Aperçu global (minimap) rendu.
    await expect(page.getByTestId('signals-minimap')).toBeVisible()

    await harvestRefresh(page, DEMO_USER)
  })

  test('requête initiale : max_points ≈ 2 × largeur du panneau, séries cohérentes', async ({
    page,
  }) => {
    const sessionId = requireSession()
    const signalRequests: Request[] = []
    page.on('request', (request) => {
      if (isWindowRequest(request, sessionId)) signalRequests.push(request)
    })

    await gotoSignalsTab(page, sessionId)
    // La première requête (max_points = 1000, avant ResizeObserver) est remplacée par
    // la requête stabilisée à la largeur réelle : attendre la stabilisation avant de choisir.
    await waitForRequestsToSettle(signalRequests)
    const settled = await lastSettledWindowRequest(signalRequests)
    expect(settled, 'aucune requête de fenêtre stabilisée (200)').not.toBeNull()

    // max_points ≈ 2 × largeur réelle du conteneur du plot (±10 %, bornes 100..4000).
    const wrapper = page.locator('[data-plot-id]').first()
    const box = await wrapper.boundingBox()
    expect(box, 'bounding box du conteneur du plot').not.toBeNull()
    const expected = Math.max(100, Math.min(4000, Math.round(box!.width * 2)))
    const requested = settled!.query.maxPoints!
    expect(requested).toBeGreaterThanOrEqual(100)
    expect(requested).toBeLessThanOrEqual(4000)
    expect(Math.abs(requested - expected)).toBeLessThanOrEqual(expected * 0.1)

    // Réponse : tableaux times/min/max de même longueur par canal (n_points cohérent).
    const streams = settled!.body.streams as Array<Record<string, unknown>> | undefined
    expect(Array.isArray(streams) && streams.length > 0, 'réponse sans stream').toBeTruthy()
    let sawChannel = false
    for (const stream of streams!) {
      for (const channel of stream.channels as Array<Record<string, unknown>>) {
        sawChannel = true
        const times = channel.times as number[]
        expect(times.length).toBe((channel.min as number[]).length)
        expect(times.length).toBe((channel.max as number[]).length)
        expect(times.length).toBeGreaterThan(0)
        expect(channel.n_points).toBe(times.length)
      }
    }
    expect(sawChannel, 'réponse sans canal').toBe(true)

    // Cohérence avec l'indicateur affiché : buckets = n_points de la première série.
    const resolutionText = (await page.getByTestId('signals-resolution').textContent()) ?? ''
    const displayedBuckets = Number(resolutionText.match(/\((\d+) buckets\)/)?.[1] ?? NaN)
    const firstChannel =
      streams!
        .flatMap((stream) => stream.channels as Array<Record<string, unknown>>)
        .find((channel) => channel.channel === 1) ??
      (streams![0].channels as Array<Record<string, unknown>>)[0]
    expect(displayedBuckets).toBe(firstChannel.n_points as number)

    await harvestRefresh(page, DEMO_USER)
  })

  test('zoom fluide : molette, glisser-sélection, double-clic reset', async ({ page }) => {
    const sessionId = requireSession()
    const signalRequests: Request[] = []
    page.on('request', (request) => {
      if (isWindowRequest(request, sessionId)) signalRequests.push(request)
    })

    await gotoSignalsTab(page, sessionId)
    await waitForRequestsToSettle(signalRequests)
    const settled0 = await lastSettledWindowRequest(signalRequests)
    expect(settled0, 'aucune requête de fenêtre stabilisée (200)').not.toBeNull()
    const span0 = settled0!.query.endS! - settled0!.query.startS!

    // Les signaux ne couvrent qu'une partie de la séance (les données EMG tiennent
    // dans les premières minutes) : toutes les gestuelles restent dans l'étendue
    // des données, sinon le panneau bascule en « Données indisponibles » (plus de
    // canvas). Étendue résolue dans le beforeAll.
    const dataStartS = refs.dataStartS
    const dataEndS = refs.dataEndS
    expect(
      dataStartS !== null && dataEndS !== null && dataEndS > dataStartS,
      'étendue des données EMG non résolue dans le beforeAll',
    ).toBeTruthy()

    const wrapper = page.locator('[data-plot-id]').first()
    const over = wrapper.locator('.u-over')
    const canvas = page.locator('[data-signal-plot-canvas]').first()
    const range = page.getByTestId('signals-range')
    const summary = page.getByTestId('signals-summary')

    // --- Molette : un cran zoome ×1.25 → nouvelle requête à plage STRICTEMENT plus étroite.
    //     Ancrage à l'extrémité gauche de la zone de tracé (t ≈ début de fenêtre) : le
    //     clamp sur fullRange donne [0, span/1.25], donc toujours dans les données.
    //     Le premier panneau peut être sous le pli (viewport 1280×720) : un point hors
    //     viewport ne reçoit aucun événement souris → on scroll d'abord le panneau.
    await wrapper.scrollIntoViewIfNeeded()
    await sleep(300)
    const rangeBeforeWheel = (await range.textContent())!
    const summaryBeforeWheel = (await summary.textContent())!
    const overBox = await over.boundingBox()
    expect(overBox, 'bounding box de la zone de tracé (.u-over)').not.toBeNull()
    await page.mouse.move(overBox!.x + 2, overBox!.y + overBox!.height / 2)
    await page.mouse.wheel(0, -120)
    const zoom1 = await waitForWindowRequest(signalRequests, settled0!.index + 1, (q) => {
      return q.endS !== null && q.startS !== null && q.endS - q.startS < span0
    })
    expect(zoom1.query.endS! - zoom1.query.startS!).toBeLessThan(span0)
    // La fenêtre reste chevauchée par l'étendue des données (canvas conservé).
    expect(zoom1.query.startS!).toBeLessThanOrEqual(dataEndS! + 0.001)
    expect(zoom1.query.endS!).toBeGreaterThanOrEqual(dataStartS! - 0.001)
    // Canvas toujours visible, résumé accessible mis à jour.
    await expect(canvas).toBeVisible()
    await expect(range).not.toHaveText(rangeBeforeWheel)
    await expect(summary).not.toHaveText(summaryBeforeWheel)

    // --- Glisser-sélection : zoom sur une sous-plage INTÉRIEURE aux données.
    //     Le pixel d'un temps t se calcule dans la fenêtre courante (zone .u-over).
    const startS1 = zoom1.query.startS!
    const endS1 = zoom1.query.endS!
    const overBox2 = await over.boundingBox()
    expect(overBox2, 'bounding box de la zone de tracé (.u-over)').not.toBeNull()
    const pxForTime = (t: number) =>
      overBox2!.x + ((t - startS1) / (endS1 - startS1)) * overBox2!.width
    const y = overBox2!.y + overBox2!.height / 2
    const extent = dataEndS! - dataStartS!
    const t0 = dataStartS! + extent * 0.05
    const t1 = dataEndS! - extent * 0.05
    expect(t1 - t0, 'sous-plage glissée trop courte').toBeGreaterThan(0)
    await page.mouse.move(pxForTime(t0), y)
    await page.mouse.down()
    await page.mouse.move((pxForTime(t0) + pxForTime(t1)) / 2, y, { steps: 5 })
    await page.mouse.move(pxForTime(t1), y, { steps: 5 })
    await page.mouse.up()
    const span1 = endS1 - startS1
    const zoom2 = await waitForWindowRequest(signalRequests, zoom1.index + 1, (q) => {
      return q.endS !== null && q.startS !== null && q.endS - q.startS < span1
    })
    // La plage glissée est contenue dans la fenêtre précédente ET dans les données.
    expect(zoom2.query.startS!).toBeGreaterThanOrEqual(startS1 - 0.5)
    expect(zoom2.query.endS!).toBeLessThanOrEqual(endS1 + 0.5)
    expect(zoom2.query.startS!).toBeGreaterThanOrEqual(dataStartS! - 0.5)
    expect(zoom2.query.endS!).toBeLessThanOrEqual(dataEndS! + 0.5)
    await expect(canvas).toBeVisible()
    await expect(range).not.toHaveText(rangeBeforeWheel)
    await expect(summary).not.toHaveText(summaryBeforeWheel)

    // --- Double-clic : retour à la plage complète. Pas de nouvelle requête attendue ici :
    //     la clé de cache initiale (même fenêtre, même résolution) est encore fraîche
    //     (`staleTime` 30 s) — le brief visait une « nouvelle requête start≈0 », mais le
    //     cache TanStack Query la supprime ; on vérifie donc le retour complet de l'UI.
    await wrapper.dblclick()
    await expect(range).toHaveText(rangeBeforeWheel)
    await expect(summary).toHaveText(summaryBeforeWheel)
    await expect(canvas).toBeVisible()

    await harvestRefresh(page, DEMO_USER)
  })

  // --- Captures d’écran (desktop 1440 px / mobile 390 px, clair et sombre) ------

  async function captureSignalsTab(
    page: Page,
    viewport: (typeof VIEWPORTS)[number],
    colorScheme: 'light' | 'dark',
  ): Promise<void> {
    const sessionId = requireSession()
    await page.addInitScript((theme) => window.localStorage.setItem('theme', theme), colorScheme)
    await page.setViewportSize({ width: viewport.width, height: viewport.height })
    await page.emulateMedia({ colorScheme, reducedMotion: 'reduce' })

    await seedSession(page, DEMO_USER)
    await page.goto(`/app/sessions/${sessionId}?tab=${TAB_SIGNALS}`)
    // Chaque écran a un h1 (PageHeader de la coque). Timeout allongé : voir gotoSignalsTab.
    await expect(page.getByRole('heading', { level: 1 }).first()).toBeVisible({ timeout: 30_000 })
    // Le canvas est réellement dessiné (taille non nulle), pas seulement monté.
    const canvas = page.locator('[data-signal-plot-canvas]').first()
    await expect(canvas).toBeVisible({ timeout: 30_000 })
    await expect(async () => {
      const size = await canvas.evaluate((el) => ({
        w: el instanceof HTMLCanvasElement ? el.width : 0,
        h: el instanceof HTMLCanvasElement ? el.height : 0,
      }))
      expect(size.w).toBeGreaterThan(0)
      expect(size.h).toBeGreaterThan(0)
    }).toPass({ timeout: 30_000 })
    // Attendre la disparition de tous les squelettes : capture de l'état chargé.
    await expect(page.locator('[data-skeleton]')).toHaveCount(0, { timeout: 30_000 })

    mkdirSync(OUT_DIR, { recursive: true })
    const file = join(OUT_DIR, `f12-app-sessions-signaux-${viewport.name}-${colorScheme}.png`)
    await page.screenshot({ path: file, fullPage: true })

    await harvestRefresh(page, DEMO_USER)
  }

  for (const viewport of VIEWPORTS) {
    for (const colorScheme of ['light', 'dark'] as const) {
      test(`capture onglet Signaux / ${viewport.name} / ${colorScheme}`, async ({ page }) => {
        await captureSignalsTab(page, viewport, colorScheme)
      })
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
    test(`axe onglet Signaux ${colorScheme}`, async ({ page }) => {
      // Navigation complète + analyse axe : au-delà du timeout par défaut.
      test.setTimeout(180_000)
      const sessionId = requireSession()
      await page.addInitScript((theme) => window.localStorage.setItem('theme', theme), colorScheme)
      await page.setViewportSize({ width: 1440, height: 900 })
      await page.emulateMedia({ colorScheme, reducedMotion: 'reduce' })

      await seedSession(page, DEMO_USER)
      await page.goto(`/app/sessions/${sessionId}?tab=${TAB_SIGNALS}`)
      // Timeout allongé : voir gotoSignalsTab (rechargement d'optimisation Vite possible).
      await expect(page.getByRole('heading', { level: 1 }).first()).toBeVisible({ timeout: 30_000 })
      await expect(page.locator('[data-signal-plot-canvas]').first()).toBeVisible({
        timeout: 30_000,
      })
      await expect(page.locator('[data-skeleton]')).toHaveCount(0, { timeout: 30_000 })
      const violations = await axeViolations(page, colorScheme === 'dark')
      expect(
        violations.map((v) => `${v.id} (${v.nodes.length})`),
        `axe Signaux (${colorScheme})`,
      ).toEqual([])

      await harvestRefresh(page, DEMO_USER)
    })
  }
})
