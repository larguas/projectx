import { expect, test, type Page } from '@playwright/test'

// F12 — Mesure de performance du visualiseur de signaux (HARNAIS DE MESURE UNIQUEMENT).
//
// Source : /tmp/opencode/brief-D-e2e.md § « Spec 2 ». La route signals est interceptée :
// la première réponse RÉELLE sert de gabarit (mêmes champs que l'API), puis toutes les
// requêtes sont satisfaites avec un payload SYNTHÉTIQUE déterministe — 8 canaux × ~2000
// points (sinusoïdes + bruit borné, graine fixe), en respectant la `max_points` demandée.
// C'est une donnée de charge, PAS une donnée présentée comme réelle.
//
// Mesure : pendant 3 s, un requestAnimationFrame enregistre les deltas d'images tandis
// qu'un wheel de zoom (×1.25, deltaY < 0) est dispatché toutes les ~150 ms sur le
// premier panel ; on loggue `[f12-perf] fps=… p50=…ms p95=…ms p99=…ms (8 canaux × ~2000 pts)`
// et on soft-assert fps ≥ 15 et p99 < 100 ms (avertissement, pas d'échec : la machine de
// CI peut être lente). Aucune capture d'écran dans cette spec.
//
// Ancrage du zoom : le curseur uPlot est positionné au bord GAUCHE de la zone de tracé
// avant la mesure — sans ça le zoom s'ancrerait au centre de la fenêtre (~1500 s), hors
// de l'étendue des données EMG ([0, ~120] s) : un seul cran suffirait à vider tous les
// panneaux (« Données indisponibles ») et la charge mesurée serait nulle. Ancré à gauche,
// chaque cran rétrécit [0, span] → [0, span/1.25], toujours chevauché par les données.
//
// Auth : mêmes mécaniques que f12-signals.spec.ts — login throttlé 10/min/IP, refresh
// token en cache par run de fichier + seedSession/harvestRefresh (rotation backend).

const API = 'http://127.0.0.1:8000'

// Compte de démonstration (make demo-data), e-mail vérifié.
const DEMO_USER = { email: 'camille.dubois@example.com', password: 'larguas' }

/** Valeur du paramètre `?tab=` de l'onglet Signaux (liste TABS en anglais). */
const TAB_SIGNALS = 'signals'

// Le login est throttlé (10/min/IP) : un refresh token par compte, mis en cache pour la
// durée du run de fichier et récolté en fin de test (rotation + blacklist côté backend).
const refreshCache: Record<string, string | null> = { [DEMO_USER.email]: null }

async function getRefreshToken(): Promise<string> {
  const cached = refreshCache[DEMO_USER.email]
  if (cached) return cached
  const deadline = Date.now() + 120_000
  for (;;) {
    const response = await fetch(`${API}/api/v1/auth/login/`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(DEMO_USER),
    })
    if (response.ok) {
      const { refresh } = (await response.json()) as { refresh: string }
      refreshCache[DEMO_USER.email] = refresh
      return refresh
    }
    // 429 : le budget a été consommé par un run précédent, on attend et réessaie.
    if (response.status === 429 && Date.now() < deadline) {
      await new Promise((resolve) => setTimeout(resolve, 5_000))
      continue
    }
    throw new Error(`f12-perf : login ${DEMO_USER.email} HTTP ${response.status}`)
  }
}

/**
 * Session pré-établie : refresh token posé dans localStorage avant tout chargement.
 * Script CONDITIONNEL : le backend fait tourner le refresh à chaque restauration, il ne
 * faut jamais réécrire un jeton plus frais déjà présent après une navigation.
 */
async function seedSession(page: Page): Promise<void> {
  const refresh = await getRefreshToken()
  await page.addInitScript((token) => {
    if (window.localStorage.getItem('emg.auth.refresh') === null) {
      window.localStorage.setItem('emg.auth.refresh', token)
    }
  }, refresh)
}

/** En fin de test : récolte le dernier jeton tourné pour chaîner la suite du run. */
async function harvestRefresh(page: Page): Promise<void> {
  const current = await page.evaluate(() => window.localStorage.getItem('emg.auth.refresh'))
  if (current) refreshCache[DEMO_USER.email] = current
}

/** Refresh → access du compte courant (met le cache à jour pour la suite). */
async function accessToken(): Promise<string> {
  const refresh = await getRefreshToken()
  const response = await fetch(`${API}/api/v1/auth/refresh/`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ refresh }),
  })
  if (!response.ok) throw new Error(`f12-perf : refresh HTTP ${response.status}`)
  const { access, refresh: rotated } = (await response.json()) as {
    access: string
    refresh: string
  }
  refreshCache[DEMO_USER.email] = rotated
  return access
}

/** Appel API brut avec jeton d'accès. */
async function apiFetch(
  token: string,
  method: 'GET' | 'POST',
  path: string,
): Promise<{ status: number; body: Record<string, unknown> }> {
  const response = await fetch(`${API}${path}`, {
    method,
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
  })
  let parsed: Record<string, unknown> = {}
  try {
    parsed = (await response.json()) as Record<string, unknown>
  } catch {
    // Corps vide : rien à parser.
  }
  return { status: response.status, body: parsed }
}

/** Toutes les séances visibles par le compte (suit la pagination du backend). */
async function listAllSessions(token: string): Promise<Array<Record<string, unknown>>> {
  const rows: Array<Record<string, unknown>> = []
  let url: string | null = '/api/v1/sessions/?page_size=100&page=1'
  while (url !== null) {
    const page = await apiFetch(token, 'GET', url)
    if (page.status !== 200) throw new Error(`f12-perf : liste des séances HTTP ${page.status}`)
    rows.push(...(page.body.results as Array<Record<string, unknown>>))
    url = (page.body.next ?? null) as string | null
  }
  return rows
}

/** Forme minimale de la réponse `GET /sessions/{id}/signals/` (gabarit réel). */
type RealChannel = {
  channel?: number
  label?: string
  start_s?: number
  end_s?: number
  [key: string]: unknown
}
type RealBody = {
  session_id?: string
  streams?: Array<{ channels?: RealChannel[]; [key: string]: unknown }>
}

// Séance analysée, résolue dans le beforeAll (aucun id en dur).
let sessionId: string | null = null

test.beforeAll(async () => {
  let access: string
  try {
    access = await accessToken()
  } catch {
    // Jeton éventuellement blacklisté/tourné par un run précédent : login frais.
    refreshCache[DEMO_USER.email] = null
    access = await accessToken()
  }

  const all = await listAllSessions(access)
  for (const row of all) {
    if (row.status !== 'completed') continue
    const analytics = await apiFetch(access, `GET`, `/api/v1/sessions/${String(row.id)}/analytics/`)
    if (analytics.status === 200) {
      sessionId = String(row.id)
      break
    }
  }
  console.log(`[f12-perf] séance=${sessionId?.slice(0, 8) ?? 'aucune'}`)
})

test.describe('F12 — performance signaux (harnais synthétique)', () => {
  test('8 canaux × ~2000 pts : fps ≥ 15 et p99 < 100 ms pendant le zoom molette', async ({
    page,
  }) => {
    test.skip(
      sessionId === null,
      'F12-perf : aucune séance terminée avec run d’analyse — harnais non exécutable.',
    )
    test.setTimeout(90_000)

    // --- Gabarit : première réponse réelle (mêmes champs que l'API). ---------------
    let template: RealBody | null = null
    let fulfilledCount = 0

    /** Canal synthétique déterministe : sinusoïde + bruit borné, n points. */
    function syntheticChannel(
      base: RealChannel,
      index: number,
      n: number,
    ): Record<string, unknown> {
      const startS = Number(base.start_s ?? 0)
      const endS = Number(base.end_s ?? startS + 120)
      const span = Math.max(endS - startS, 0.001)
      const freq = 0.5 + index * 0.37 // fréquences distinctes par canal
      const phase = (index * Math.PI) / 4
      let state = 0x9e3779b9 ^ (index + 1)
      const rnd = (): number => {
        // LCG déterministe borné [-1, 1].
        state = (Math.imul(state, 48271) + 11) >>> 0
        return (state % 10_000) / 5_000 - 1
      }
      const times: number[] = []
      const min: number[] = []
      const max: number[] = []
      for (let i = 0; i < n; i += 1) {
        const t = startS + (i * span) / Math.max(1, n - 1)
        times.push(Number(t.toFixed(4)))
        const value = 300 + 500 * Math.sin(2 * Math.PI * freq * t + phase)
        const noise = 20 * rnd() // borné : garantit min ≤ max (marge ±25)
        min.push(Number((value - 25 + noise).toFixed(1)))
        max.push(Number((value + 25 - noise).toFixed(1)))
      }
      return { ...base, channel: index + 1, times, min, max, n_points: n }
    }

    /** 8 canaux (ch1..ch8 du stream), en respectant la `max_points` demandée. */
    function buildSynthetic(requestedMaxPoints?: number): Record<string, unknown> {
      const body = template as RealBody
      const stream = body.streams?.[0]
      if (!stream || !Array.isArray(stream.channels) || stream.channels.length === 0) {
        throw new Error('f12-perf : gabarit réel sans canal — payload synthétique impossible')
      }
      const baseChannel = stream.channels[0]
      const n = Math.min(2000, Math.max(50, Math.round(requestedMaxPoints ?? 2000)))
      return {
        session_id: body.session_id,
        streams: [
          {
            ...stream,
            channels: Array.from({ length: 8 }, (_, i) => syntheticChannel(baseChannel, i, n)),
          },
        ],
      }
    }

    await page.route(/\/api\/v1\/sessions\/[^/]+\/signals\//, async (route) => {
      if (template === null) {
        const response = await route.fetch()
        template = (await response.json()) as RealBody
      }
      const maxPointsParam = new URL(route.request().url()).searchParams.get('max_points')
      const maxPoints = Number(maxPointsParam ?? 0)
      fulfilledCount += 1
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify(
          buildSynthetic(Number.isFinite(maxPoints) && maxPoints > 0 ? maxPoints : undefined),
        ),
      })
    })

    // --- Chargement de l'onglet Signaux (8 panels attendus). -----------------------
    // Brief : desktop 1440×900, thème clair.
    await page.addInitScript(() => window.localStorage.setItem('theme', 'light'))
    await page.setViewportSize({ width: 1440, height: 900 })
    await page.emulateMedia({ colorScheme: 'light' })
    await seedSession(page)
    await page.goto(`/app/sessions/${sessionId}?tab=${TAB_SIGNALS}`)
    // Timeout allongé : sur un serveur Vite frais, l'optimisation dépendance `uplot`
    // force un rechargement complet en cours de navigation (bootstrap repris depuis le
    // refresh token de localStorage).
    await expect(page.getByRole('heading', { level: 1 }).first()).toBeVisible({ timeout: 30_000 })

    // ch1/ch2 déclarés + 6 canaux « raw » du stream emg_raw = 8 plots.
    const canvases = page.locator('[data-signal-plot-canvas]')
    await expect(canvases).toHaveCount(8, { timeout: 30_000 })
    await expect(page.locator('[data-skeleton]')).toHaveCount(0, { timeout: 30_000 })

    // Stabilisation : la première requête (max_points = 1000, avant ResizeObserver) est
    // remplacée par la requête stabilisée à la largeur réelle — mesurer après.
    const settleStart = Date.now()
    let lastCount = -1
    let stableSince = 0
    for (;;) {
      if (fulfilledCount !== lastCount) {
        lastCount = fulfilledCount
        stableSince = Date.now()
      } else if (stableSince > 0 && Date.now() - stableSince >= 400) {
        break
      }
      if (Date.now() - settleStart > 5_000) break
      await new Promise((resolve) => setTimeout(resolve, 100))
    }

    // --- Mesure : rAF 3 s + wheel de zoom ×1.25 toutes les ~150 ms. -----------------
    // Positionner le curseur uPlot au bord gauche du tracé (le handler wheel ancre le
    // zoom sur `up.cursor.left`, sinon centre de fenêtre) — voir en-tête de fichier.
    // Le premier panneau peut être sous le pli : un point hors viewport ne reçoit
    // aucun événement souris → on scroll d'abord le panneau.
    const wrapper = page.locator('[data-plot-id]').first()
    await wrapper.scrollIntoViewIfNeeded()
    await page.waitForTimeout(300)
    const overBox = await wrapper.locator('.u-over').first().boundingBox()
    expect(overBox, 'zone de tracé (.u-over) du premier panneau').not.toBeNull()
    await page.mouse.move(overBox!.x + 2, overBox!.y + overBox!.height / 2)

    const requestsBefore = fulfilledCount
    const rangeBefore = (await page.getByTestId('signals-range').textContent()) ?? ''
    const perf = await page.evaluate(async () => {
      const target =
        document.querySelector('[data-plot-id="signals-plot-1"]') ??
        document.querySelector('[data-plot-id]')
      if (!target) throw new Error('f12-perf : aucun panneau [data-plot-id] trouvé')
      const deltas: number[] = []
      const start = performance.now()
      let last = start
      // Zoom continu (deltaY < 0 → ×1.25) ; MIN_SPAN_S = 0.05 s n'est pas atteint en ~20 crans.
      const wheelTimer = window.setInterval(() => {
        target.dispatchEvent(new WheelEvent('wheel', { deltaY: -120, bubbles: true }))
      }, 150)
      await new Promise<void>((resolve) => {
        const tick = (now: number) => {
          deltas.push(now - last)
          last = now
          if (now - start < 3_000) requestAnimationFrame(tick)
          else resolve()
        }
        requestAnimationFrame(tick)
      })
      window.clearInterval(wheelTimer)
      deltas.shift() // premier delta = démarrage de l'enregistrement, non représentatif
      const sorted = [...deltas].sort((a, b) => a - b)
      const quantile = (p: number): number =>
        sorted[Math.min(sorted.length - 1, Math.floor(p * sorted.length))] ?? 0
      return {
        fps: deltas.length / 3,
        p50: quantile(0.5),
        p95: quantile(0.95),
        p99: quantile(0.99),
      }
    })

    console.log(
      `[f12-perf] fps=${Math.round(perf.fps * 10) / 10} ` +
        `p50=${Math.round(perf.p50 * 10) / 10}ms p95=${Math.round(perf.p95 * 10) / 10}ms ` +
        `p99=${Math.round(perf.p99 * 10) / 10}ms (8 canaux × ~2000 pts)`,
    )

    // Saineté du harnais : le zoom a bel et bien été appliqué — la durée affichée de la
    // fenêtre a strictement rétréci. NB : aucune nouvelle requête pendant la mesure n'est
    // attendue ni exigée ici : le cadence du wheel (~150 ms) réarme en permanence le
    // debounce 150 ms de useSignalWindow, et toute la charge mesurée est le re-rendu +
    // l'auto-échelle Y des 8 panneaux sur les données conservées (keepPreviousData).
    // Le compteur reste informatif.
    const range = page.getByTestId('signals-range')
    await expect(range).not.toHaveText(rangeBefore)
    const rangeAfter = (await range.textContent()) ?? ''
    const durationOf = (text: string): number | null => {
      const m = /durée (\d+):(\d{2})/.exec(text)
      return m ? Number(m[1]) * 60 + Number(m[2]) : null
    }
    const durBefore = durationOf(rangeBefore)
    const durAfter = durationOf(rangeAfter)
    expect(durBefore, `durée initiale non parsée : « ${rangeBefore} »`).not.toBeNull()
    expect(durAfter, `durée finale non parsée : « ${rangeAfter} »`).not.toBeNull()
    expect(durAfter!, 'le zoom molette doit rétrécir la durée de fenêtre affichée').toBeLessThan(
      durBefore!,
    )
    console.log(
      `[f12-perf] fenêtre « ${rangeBefore} » → « ${rangeAfter} » ` +
        `(nouvelles requêtes pendant la mesure : ${fulfilledCount - requestsBefore})`,
    )

    // Soft asserts (brief) : avertissements, pas d'échec — machine de CI potentiellement lente.
    if (perf.fps < 15)
      console.warn(`[f12-perf] SOFT FAIL fps=${Math.round(perf.fps * 10) / 10} < 15`)
    if (perf.p99 >= 100)
      console.warn(`[f12-perf] SOFT FAIL p99=${Math.round(perf.p99 * 10) / 10}ms ≥ 100ms`)

    await harvestRefresh(page)
  })
})
