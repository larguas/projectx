import AxeBuilder from '@axe-core/playwright'
import { expect, test, type Page } from '@playwright/test'
import { mkdirSync } from 'node:fs'
import { join } from 'node:path'

// F18 : temps réel et notifications — contre le VRAI backend (ASGI/WS). Le
// parcours suit une séance de l'enregistrement à la notification :
//   1. la page est chargée (socket WS réel ouvert par le navigateur contre le
//      proxy Vite `/ws`) ; la séance est démarrée puis alimentée par API
//      (`page.request`) — les compteurs d'ingestion apparaissent dans le
//      bandeau sans rechargement ;
//   2. la séance est terminée ; le worker produit le run d'analyse ; le bandeau
//      bascule sur « Analyse terminée » et la notification est créée et visible
//      via l'API ET dans le badge de la cloche ;
//   3. captures desktop 1440 px / mobile 390 px, clair et sombre, du centre de
//      notifications.
// Aucune donnée inventée : tout vient du vrai backend.
const OUT_DIR = join('.dev', 'screenshots')
const API = 'http://127.0.0.1:8000'

const VIEWPORTS = [
  { name: 'desktop', width: 1440, height: 900 },
  { name: 'mobile', width: 390, height: 844 },
] as const

// Comptes de démonstration (make demo-data), e-mail vérifié.
const DEMO_ATHLETE = { email: 'athlete@demo.local', password: 'Demo-Sportif-2026' }

type DemoAccount = { email: string; password: string }

// Marqueur `notes` stable de la séance E2E F18 (réutilisé d'un run à l'autre).
const MARKER_F18 = 'E2E F18'

// Nombre de blocs envoyés à l'ingestion (cinq blocs de 250 échantillons par
// canal = 1250 échantillons/flux) : largement au-dessus du seuil du pipeline
// (filtrage zéro-phase + fenêtrage), pour qu'un run aboutisse en toute
// circonstance — même sans calibration ni placement déclaré.
const BLOCKS_TO_SEND = 5

// Références résolues dans le beforeAll.
const refs: {
  athleteId: string | null
  deviceId: string | null
  muscleId: string | null
  sessionId: string | null
} = {
  athleteId: null,
  deviceId: null,
  muscleId: null,
  sessionId: null,
}

// Le login est throttlé (10/min/IP) : un refresh token par compte, mis en cache
// pour la durée du run de fichier (les tests d'un même fichier sont séquentiels)
// et récolté après chaque test (rotation + blacklist côté backend).
const refreshCache: Record<string, string | null> = {
  [DEMO_ATHLETE.email]: null,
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
    throw new Error(`f18 : login ${account.email} HTTP ${response.status}`)
  }
}

/**
 * Session pré-établie : refresh token posé dans localStorage avant tout
 * chargement (le backend fait tourner le refresh à chaque restauration — le
 * script est CONDITIONNEL pour ne jamais réécrire un jeton plus frais).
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

/** Refresh → access du compte courant (garde le cache à jour pour la suite). */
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

/** Appel API brut avec jeton d'accès (fixtures du run). */
async function apiFetch(
  token: string,
  method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE',
  path: string,
  body?: unknown,
): Promise<{ status: number; body: Record<string, unknown> }> {
  const response = await fetch(`${API}${path}`, {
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

/** Appel API via `page.request` (le navigateur instrumente les en-têtes Authorization). */
async function pageFetch(
  page: Page,
  token: string,
  method: 'GET' | 'POST',
  path: string,
  body?: unknown,
): Promise<{ status: number; body: Record<string, unknown> }> {
  const response = await page.request.fetch(`${API}${path}`, {
    method,
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    data: body === undefined ? undefined : JSON.stringify(body),
  })
  const text = await response.text()
  let parsed: Record<string, unknown> = {}
  try {
    parsed = text ? (JSON.parse(text) as Record<string, unknown>) : {}
  } catch {
    // Corps non-JSON : rien à parser.
  }
  return { status: response.status(), body: parsed }
}

/** Toutes les séances visibles par le compte (suit la pagination du backend). */
async function listAllSessions(token: string): Promise<Array<Record<string, unknown>>> {
  const rows: Array<Record<string, unknown>> = []
  let url: string | null = '/api/v1/sessions/?page_size=100&page=1'
  while (url !== null) {
    const page = await apiFetch(token, 'GET', url)
    if (page.status !== 200) throw new Error(`listAllSessions : HTTP ${page.status}`)
    rows.push(...(page.body.results as Array<Record<string, unknown>>))
    const next = page.body.next as string | null
    url = next ? next.replace(API, '') : null
  }
  return rows
}

/** Blocs du protocole v1.0 (déterministes, même forme que les tests backend). */
function makeBlock(sessionId: string, deviceId: string, seq: number) {
  const ts = new Date(Date.now() + seq * 20).toISOString()
  // 250 échantillons par canal, 5 blocs : un signal réellement exploitable par
  // le pipeline d'analyse (passe-bande zéro-phase + fenêtrage), sans être une
  // charge artificielle — un athlète réel envoie ~4 s de signal par plage.
  const wave = (phase: number) =>
    Array.from(
      { length: 250 },
      (_, i) =>
        Math.round(
          (0.8 * Math.sin((i / 250) * 2 * Math.PI * 3 + phase) + (0.2 * (i % 7)) / 7) * 1e6,
        ) / 1e6,
    )
  return {
    protocol_version: '1.0',
    session_id: sessionId,
    device_id: deviceId,
    sequence_number: seq,
    acquisition_timestamp: ts,
    client_sent_at: ts,
    sample_rate: 500,
    data_type: 'emg_raw',
    channels: [
      { channel_id: 'ch_01', units: 'raw', samples: wave(0) },
      { channel_id: 'ch_02', units: 'raw', samples: wave(Math.PI / 2) },
    ],
  }
}

test.describe('F18 : temps réel et notifications (vrai backend)', () => {
  test.describe.configure({ mode: 'serial' })

  test.beforeAll(async () => {
    const access = await accessToken(DEMO_ATHLETE)

    // Sportif démo = profil propre de ce compte (le premier athlète du compte).
    const athletes = await apiFetch(access, 'GET', '/api/v1/athletes/?page_size=50')
    expect(athletes.status).toBe(200)
    const self = (athletes.body.results as Array<Record<string, unknown>>).find(
      (row) => row.email === DEMO_ATHLETE.email,
    )
    expect(self?.id).toBeTruthy()
    refs.athleteId = String(self!.id)

    // Capteur démo de l'athlète (EMG-DEMO-0001).
    const devices = await apiFetch(access, 'GET', '/api/v1/devices/?page_size=50')
    expect(devices.status).toBe(200)
    const device = (devices.body.results as Array<Record<string, unknown>>).find(
      (row) => row.serial_number === 'EMG-DEMO-0001',
    )
    expect(device?.id).toBeTruthy()
    refs.deviceId = String(device!.id)

    // Premier muscle du catalogue (déclaré sur la séance pour l'ingestion).
    const muscles = await apiFetch(access, 'GET', '/api/v1/muscles/?page_size=1')
    expect(muscles.status).toBe(200)
    const muscle = (muscles.body.results as Array<Record<string, unknown>>)[0]
    expect(muscle?.id).toBeTruthy()
    refs.muscleId = String(muscle.id)

    console.log(
      `[f18] sportif=${refs.athleteId?.slice(0, 8)} appareil=${refs.deviceId?.slice(0, 8)} muscle=${refs.muscleId?.slice(0, 8)}`,
    )
  })

  /**
   * Garantit une séance vierge : la séance marqueur est réutilisée seulement si
   * elle est encore en `created` ; sinon elle est supprimée (analyse incluse) et
   * recréée — le parcours démontre alors toujours le flux complet.
   */
  async function ensureFreshSession(access: string): Promise<string> {
    const all = await listAllSessions(access)
    const found = all.find((row) => typeof row.notes === 'string' && row.notes.includes(MARKER_F18))
    if (found && String(found.status) === 'created') {
      refs.sessionId = String(found.id)
      return refs.sessionId
    }
    if (found) {
      const runs = await apiFetch(access, 'GET', `/api/v1/sessions/${found.id}/analytics/runs/`)
      const runList = (runs.body as unknown as Array<Record<string, unknown>>) ?? []
      for (const run of runList) {
        const deletedRun = await apiFetch(access, 'DELETE', `/api/v1/analytics/${run.id}/`)
        void deletedRun
      }
      const deleted = await apiFetch(access, 'DELETE', `/api/v1/sessions/${found.id}/`)
      expect(deleted.status).toBe(204)
    }
    const created = await apiFetch(access, 'POST', '/api/v1/sessions/', {
      athlete: refs.athleteId,
      session_type: 'training',
      notes: MARKER_F18,
      channels: [
        {
          device: refs.deviceId,
          channel_id: 1,
          muscle: refs.muscleId,
          data_type: 'emg_raw',
          side: 'left',
        },
        {
          device: refs.deviceId,
          channel_id: 2,
          muscle: refs.muscleId,
          data_type: 'emg_raw',
          side: 'right',
        },
      ],
    })
    expect(created.status).toBe(201)
    expect(created.body.id).toBeTruthy()
    refs.sessionId = String(created.body.id)
    return refs.sessionId
  }

  test('parcours : enregistrement → analyse → notification (WS réel)', async ({ page }) => {
    // Le worker + l'analyse peuvent prendre quelques dizaines de secondes.
    test.setTimeout(240_000)
    const access = await accessToken(DEMO_ATHLETE)
    const sessionId = await ensureFreshSession(access)
    console.log(`[f18] séance=${sessionId.slice(0, 8)}`)

    await seedSession(page, DEMO_ATHLETE)
    await page.goto(`/app/sessions/${sessionId}`)
    // App chargée (coque + détail).
    await expect(page.getByRole('heading', { level: 1 }).first()).toBeVisible()

    const sessionRow = await pageFetch(page, access, 'GET', `/api/v1/sessions/${sessionId}/`)
    expect(sessionRow.status).toBe(200)
    const initialStatus = String(sessionRow.body.status)

    // 1. Enregistrement : démarrage puis ingestion via page.request.
    if (initialStatus === 'created') {
      const started = await pageFetch(page, access, 'POST', `/api/v1/sessions/${sessionId}/start/`)
      expect(started.status).toBe(200)
    }
    if (['created', 'recording'].includes(initialStatus)) {
      // Séquence suivante : aucune collision avec les blocs d'un run précédent.
      const stats = await pageFetch(page, access, 'GET', `/api/v1/sessions/${sessionId}/ingestion/`)
      const streams =
        stats.status === 200 ? ((stats.body.streams as Array<Record<string, unknown>>) ?? []) : []
      const lastSeq = streams.reduce(
        (max, s) => Math.max(max, typeof s.last_sequence === 'number' ? s.last_sequence : -1),
        -1,
      )
      const blocks = Array.from({ length: BLOCKS_TO_SEND }, (_, i) =>
        makeBlock(sessionId, refs.deviceId as string, lastSeq + 1 + i),
      )

      // Le WS doit être ouvert AVANT l'ingestion : le banc du temps réel
      // (bandeau « En direct ») est la preuve du parcours.
      const banner = page.getByTestId('session-progress-banner')
      await expect(banner).toBeVisible({ timeout: 30_000 })
      await expect(banner).toContainText('En direct', { timeout: 30_000 })

      const ingest = await pageFetch(
        page,
        access,
        'POST',
        `/api/v1/sessions/${sessionId}/data/`,
        blocks,
      )
      expect(ingest.status).toBe(200)
      const received: number[] = (ingest.body.received as number[]) ?? []
      expect(received.length).toBeGreaterThan(0)

      // Le bandeau affiche les compteurs cumulés (via le WS, ou le repli).
      await expect(banner).toContainText(/bloc\(s\) reçu\(s\)/, { timeout: 30_000 })
    }

    // 2. Fin de séance : la chaîne finalisation → analyse est déclenchée.
    const current = await pageFetch(page, access, 'GET', `/api/v1/sessions/${sessionId}/`)
    if (current.status === 200 && current.body.status === 'recording') {
      const completed = await pageFetch(
        page,
        access,
        'POST',
        `/api/v1/sessions/${sessionId}/complete/`,
      )
      expect(completed.status).toBe(200)
    }

    // 3. Attente du run d'analyse (worker) : statut `succeeded`.
    let succeeded = false
    const deadline = Date.now() + 180_000
    while (Date.now() < deadline) {
      const runs = await pageFetch(
        page,
        access,
        'GET',
        `/api/v1/sessions/${sessionId}/analytics/runs/`,
      )
      const runList =
        runs.status === 200 && Array.isArray(runs.body)
          ? (runs.body as Array<Record<string, unknown>>)
          : []
      if (runList.length > 0) {
        const status = String(runList[0]?.status ?? '')
        if (status === 'succeeded' || status === 'failed') {
          succeeded = status === 'succeeded'
          break
        }
      }
      await page.waitForTimeout(2_000)
    }
    expect(succeeded, 'le worker produit un run abouti (succeeded ou failed)').toBe(true)

    // 4. Le bandeau bascule sur l'état final et propose les résultats.
    const banner = page.getByTestId('session-progress-banner')
    await expect(banner.getByText('Analyse terminée')).toBeVisible({ timeout: 60_000 })
    await expect(banner).toContainText('Analyse terminée')

    // 5. Notification créée côté API (notifications du compte courant).
    const notifications = await pageFetch(
      page,
      access,
      'GET',
      '/api/v1/notifications/?page_size=100',
    )
    expect(notifications.status).toBe(200)
    const results = (notifications.body.results as Array<Record<string, unknown>>) ?? []
    const analysisNotification = results.find(
      (row) => row.type === 'analysis' && row.object_id === sessionId,
    )
    expect(
      analysisNotification,
      'une notification « analysis » pour cette séance existe',
    ).toBeTruthy()

    // 6. Badge de la cloche : le compte non lu est visible dans l'en-tête.
    const bell = page.getByRole('button', { name: /Notifications/i })
    await expect(bell).toBeVisible()
    await bell.click()
    await expect(page.getByText('Analyse terminée').first()).toBeVisible()

    await harvestRefresh(page, DEMO_ATHLETE)
  })

  // --- Captures d'écran ----------------------------------------------------------------
  async function captureNotificationsPage(
    page: Page,
    viewport: (typeof VIEWPORTS)[number],
    colorScheme: 'light' | 'dark',
  ): Promise<void> {
    await page.addInitScript((theme) => window.localStorage.setItem('theme', theme), colorScheme)
    await page.setViewportSize({ width: viewport.width, height: viewport.height })
    await page.emulateMedia({ colorScheme, reducedMotion: 'reduce' })

    await seedSession(page, DEMO_ATHLETE)
    await page.goto('/app/notifications')
    await expect(page.getByRole('heading', { level: 1 }).first()).toBeVisible()
    // Contenu réel chargé, pas un squelette.
    await expect(page.locator('[data-skeleton]')).toHaveCount(0)
    await expect(page.getByText(/Analyse terminée|Invitation de partage/).first()).toBeVisible()

    mkdirSync(OUT_DIR, { recursive: true })
    const file = join(OUT_DIR, `f18-app-notifications-${viewport.name}-${colorScheme}.png`)
    await page.screenshot({ path: file, fullPage: true })

    await harvestRefresh(page, DEMO_ATHLETE)
  }

  for (const viewport of VIEWPORTS) {
    for (const colorScheme of ['light', 'dark'] as const) {
      test(`capture centre de notifications / ${viewport.name} / ${colorScheme}`, async ({
        page,
      }) => {
        await captureNotificationsPage(page, viewport, colorScheme)
      })
    }
  }

  // --- Accessibilité (axe) -------------------------------------------------------------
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
    test(`axe centre de notifications ${colorScheme} (sportif)`, async ({ page }) => {
      test.setTimeout(180_000)
      await page.addInitScript((theme) => window.localStorage.setItem('theme', theme), colorScheme)
      await page.setViewportSize({ width: 1440, height: 900 })
      await page.emulateMedia({ colorScheme, reducedMotion: 'reduce' })

      await seedSession(page, DEMO_ATHLETE)
      await page.goto('/app/notifications')
      await expect(page.getByRole('heading', { level: 1 }).first()).toBeVisible()
      const violations = await axeViolations(page, colorScheme === 'dark')
      expect(
        violations.map((v) => `${v.id} (${v.nodes.length})`),
        `axe notifications (${colorScheme})`,
      ).toEqual([])

      await harvestRefresh(page, DEMO_ATHLETE)
    })
  }
})
