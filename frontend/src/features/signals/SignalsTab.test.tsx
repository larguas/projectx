/**
 * F12 — Tests de l'onglet « Signaux » (assemblage, brief C).
 *
 * `SignalPlot` est mocké (pas de canvas 2D / uPlot sous jsdom) : le mock enregistre
 * les props par `plotId` pour asserter phases/annotations/overlay/export. La
 * Minimap reste réelle (garde-boucle contexte 2D nul). Handlers MSW typés ;
 * les payloads signaux sont des réponses brutes snake_case du schéma généré
 * (`fixtures.ts`, `SessionSignals`).
 */
import { delay, http, HttpResponse } from 'msw'
import { act, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'

import type { components } from '@/api/schema'
import { TEST_API_ORIGIN } from '@/test/api-origin'
import { renderWithProviders } from '@/test/render'
import { server } from '@/test/server'

import type { UseSessionEventsResult } from '../realtime/hooks'

vi.stubEnv('VITE_API_BASE_URL', TEST_API_ORIGIN)

// jsdom : pas de canvas 2D / uPlot → mock SignalPlot (props enregistrées par plotId).
const plotRegistry = vi.hoisted(() => new Map<string, Record<string, unknown>>())

vi.mock('./SignalPlot', () => ({
  SignalPlot: (props: Record<string, unknown>) => {
    plotRegistry.set(String(props.plotId), props)
    return <canvas id={String(props.plotId)} data-testid="signal-plot" />
  },
}))

// Export PNG mocké : on assert la composition et le nom de fichier, sans dessin.
const exportCalls = vi.hoisted(
  () => [] as Array<{ panelCount: number; title: string | undefined; filename: string }>,
)

vi.mock('./exportPng', () => ({
  composePanels: (panels: unknown[], options: { title?: string }) => ({
    panels,
    title: options.title,
  }),
  downloadCanvas: (composed: { panels: unknown[]; title?: string }, filename: string) => {
    exportCalls.push({ panelCount: composed.panels.length, title: composed.title, filename })
  },
}))

// Imports dynamiques APRÈS le stub : le client d'API résout l'origine au chargement.
const { SignalsTab } = await import('./SignalsTab')
const { rawBackendResponse } = await import('./fixtures')
const { succeededRunFixture } = await import('../analytics/fixtures')

type SessionDetail = components['schemas']['SessionDetail']

const O = TEST_API_ORIGIN
const SESSION_ID = 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee'
const ATHLETE_ID = '11111111-2222-4333-8444-555555555555'

const SIGNALS_URL = `${O}/api/v1/sessions/${SESSION_ID}/signals/`
const RUN_URL = `${O}/api/v1/sessions/${SESSION_ID}/analytics/`

const DEVICE_REF = {
  id: 'dev-1',
  name: 'Capteur démo',
  device_model: { id: 'model-1', manufacturer: 'Demo', name: 'EMG-X' },
}

/** Réponse brute EMG seule (2 canaux, 4 buckets) — pas de flux IMU non déclaré. */
const emgOnlyPayload = {
  ...rawBackendResponse,
  streams: rawBackendResponse.streams.filter((stream) => stream.data_type === 'emg_raw'),
}

/** Séance terminée de 42 min (08:00 → 08:42 UTC), deux canaux EMG déclarés. */
function makeSession(overrides: Partial<SessionDetail> = {}): SessionDetail {
  return {
    id: SESSION_ID,
    athlete: { id: ATHLETE_ID, sport: 'Rugby', display_name: null },
    session_type: 'training',
    setup: null,
    setup_declared: false,
    exercise: null,
    workout: null,
    status: 'completed',
    source: 'mobile',
    protocol_version: 1,
    started_at: '2026-11-20T08:00:00Z',
    ended_at: '2026-11-20T08:42:00Z',
    calibration_type: null,
    created_at: '2026-11-20T07:55:00Z',
    warnings: [],
    notes: '',
    acquisition_config: null,
    channels: [
      {
        id: 'ch-1',
        device: DEVICE_REF,
        channel_id: 1,
        muscle: { id: 'mus-1', name: 'Biceps brachial', muscle_group: 'mg-1' },
        side: 'left',
        data_type: 'emg_raw',
        units: 'µV',
        calibration: null,
      },
      {
        id: 'ch-2',
        device: DEVICE_REF,
        channel_id: 2,
        muscle: { id: 'mus-2', name: 'Deltoïde antérieur', muscle_group: 'mg-1' },
        side: 'right',
        data_type: 'emg_raw',
        units: 'µV',
        calibration: null,
      },
    ],
    devices: [],
    annotations: [],
    editable: false,
    ...overrides,
  }
}

/** Rendu de l'onglet ; les handlers MSW sont fournis par chaque test. */
function renderTab(session: SessionDetail = makeSession(), realtime?: UseSessionEventsResult) {
  return renderWithProviders([
    {
      path: '*',
      element: <SignalsTab sessionId={SESSION_ID} session={session} realtime={realtime} />,
    },
  ])
}

/** Handler signaux : payload brut (optionnellement différé). */
function signalsHandler(payload: Record<string, unknown>, delayMs = 0) {
  return http.get(SIGNALS_URL, async () => {
    if (delayMs > 0) await delay(delayMs)
    return HttpResponse.json(payload)
  })
}

/** Run courant réussi : phases d'activation par canal (fixtures analytics). */
const runHandler = http.get(RUN_URL, () => HttpResponse.json(succeededRunFixture(SESSION_ID)))

afterEach(() => {
  plotRegistry.clear()
  exportCalls.length = 0
})

describe('SignalsTab — chargement progressif', () => {
  it('affiche des squelettes tant que la fenêtre n’est pas résolue, puis les panneaux', async () => {
    server.use(signalsHandler(emgOnlyPayload, 300), runHandler)
    renderTab()

    const skeleton = screen.getByTestId('signals-skeleton')
    expect(skeleton).toHaveAttribute('aria-busy', 'true')
    expect(screen.queryByTestId('signal-plot')).not.toBeInTheDocument()

    await screen.findAllByTestId('signal-plot')
    // Deux canaux déclarés → deux plots + indicateur de résolution (4 buckets).
    expect(screen.getAllByTestId('signal-plot')).toHaveLength(2)
    expect(screen.getByText('Affichage décimé : min/max par pixel (4 buckets)')).toBeInTheDocument()
  })
})

describe('SignalsTab — états globaux', () => {
  it('affiche un état vide honnête sur 409 session_not_completed', async () => {
    server.use(
      http.get(SIGNALS_URL, () =>
        HttpResponse.json(
          // Enveloppe `ErrorResponse` : le payload d'erreur est sous `.error`.
          { error: { code: 'session_not_completed', message: 'Séance non terminée' } },
          { status: 409 },
        ),
      ),
      runHandler,
    )
    renderTab()

    const empty = await screen.findByTestId('signals-empty-not-completed')
    expect(within(empty).getByText('Signaux non disponibles')).toBeInTheDocument()
    expect(screen.queryByTestId('signal-plot')).not.toBeInTheDocument()
  })

  it('affiche « aucun signal » quand aucun canal n’est déclaré et la réponse est vide', async () => {
    server.use(signalsHandler({ session_id: SESSION_ID, streams: [] }), runHandler)
    renderTab(makeSession({ channels: [] }))

    const empty = await screen.findByTestId('signals-empty-no-data')
    expect(within(empty).getByText('Aucun signal enregistré')).toBeInTheDocument()
  })

  it('affiche un état partiel par canal quand un canal déclaré manque à la réponse', async () => {
    const payload = {
      ...emgOnlyPayload,
      streams: emgOnlyPayload.streams.map((stream) => ({
        ...stream,
        channels: stream.channels.filter((channel) => channel.channel === 1),
      })),
    }
    server.use(signalsHandler(payload), runHandler)
    renderTab()

    await screen.findAllByTestId('signal-plot')
    expect(screen.getAllByTestId('signal-plot')).toHaveLength(1)
    expect(screen.getByTestId('signals-channel-unavailable')).toHaveTextContent(
      'Données indisponibles pour ce canal.',
    )
    // Jamais d'erreur globale pour un canal manquant.
    expect(screen.queryByTestId('signals-error')).not.toBeInTheDocument()
  })

  it('affiche l’état erreur avec « Réessayer » sur une autre erreur HTTP', async () => {
    server.use(
      http.get(SIGNALS_URL, () =>
        HttpResponse.json(
          { error: { code: 'internal_error', message: 'Erreur' } },
          { status: 500 },
        ),
      ),
      runHandler,
    )
    renderTab()

    const error = await screen.findByTestId('signals-error')
    expect(error).toBeInTheDocument()
    expect(screen.queryByTestId('signal-plot')).not.toBeInTheDocument()
  })
})

describe('SignalsTab — sélection des canaux et mode superposé', () => {
  it('masque un canal au sélecteur, puis bascule en mode superposé (phases fusionnées)', async () => {
    const user = userEvent.setup()
    server.use(signalsHandler(emgOnlyPayload), runHandler)
    renderTab()
    await screen.findAllByTestId('signal-plot')

    const selector = screen.getByTestId('signals-channels')

    // Décocher le canal 2 → seul le plot du canal 1 reste.
    await user.click(within(selector).getByLabelText('Deltoïde antérieur — Droit'))
    expect(screen.getAllByTestId('signal-plot')).toHaveLength(1)

    // « Aucun » → plus aucun plot, export désactivé ; « Tous » → restauré.
    await user.click(within(selector).getByRole('button', { name: 'Aucun' }))
    expect(screen.queryByTestId('signal-plot')).not.toBeInTheDocument()
    expect(screen.getByTestId('signals-export')).toBeDisabled()

    await user.click(within(selector).getByRole('button', { name: 'Tous' }))
    expect(screen.getAllByTestId('signal-plot')).toHaveLength(2)
    expect(screen.getByTestId('signals-export')).toBeEnabled()

    // Mode superposé → plot unique, séries overlay, phases = union dédupliquée.
    await user.click(within(selector).getByLabelText('Superposer les canaux'))
    const overlayPlot = screen.getByTestId('signal-plot')
    expect(overlayPlot).toHaveAttribute('id', 'signals-plot-overlay')
    const props = plotRegistry.get('signals-plot-overlay')
    expect(props?.overlay).toHaveLength(2)
    expect(props?.units).toBe('raw')
    expect(props?.phases).toEqual([
      { startS: 1.8, endS: 5.4 },
      { startS: 2.5, endS: 6.75 },
      { startS: 10.2, endS: 14.9 },
    ])

    // Normalisation : sous-option active en mode superposé ; ÷ pic par canal.
    await user.click(within(selector).getByLabelText('Normaliser l’axe (÷ max par canal)'))
    expect(
      screen.getByText(
        'Les amplitudes deviennent comparables entre canaux ; les valeurs absolues ne sont plus représentées.',
      ),
    ).toBeInTheDocument()
    const normalized = plotRegistry.get('signals-plot-overlay')?.overlay as Array<{
      id: string
      series: { max: number[] } | null
    }>
    const byId = new Map(normalized.map((entry) => [entry.id, entry]))
    expect(byId.get('ch-1')?.series?.max[0]).toBeCloseTo(1) // pic 10 → 10/10
    expect(byId.get('ch-2')?.series?.max[0]).toBeCloseTo(1) // pic 6 → 6/6
  })
})

describe('SignalsTab — résumé, annotations et run', () => {
  it('résume min/max/unités/durée par canal visible (valeurs connues des fixtures)', async () => {
    server.use(signalsHandler(emgOnlyPayload), runHandler)
    renderTab()
    await screen.findAllByTestId('signal-plot')

    expect(screen.getByTestId('signals-summary')).toHaveTextContent(
      'Résumé des signaux affichés : Biceps brachial — Gauche : minimum -10.0, maximum 10.0 (raw) sur une durée de 42:00. Deltoïde antérieur — Droit : minimum -6.0, maximum 6.0 (raw) sur une durée de 42:00.',
    )
    expect(screen.getByTestId('signals-range')).toHaveTextContent('0:00–42:00')
  })

  it('transmet au plot les phases du run et les annotations de séance (rien d’inventé)', async () => {
    const session = makeSession({
      annotations: [
        { kind: 'set_start', offset_ms: 0 },
        { kind: 'note', offset_ms: 112000, text: 'Pause' },
      ],
    })
    server.use(signalsHandler(emgOnlyPayload), runHandler)
    renderTab(session)
    await screen.findAllByTestId('signal-plot')

    // Liste des annotations (libellé localisé + m:ss).
    const annotations = screen.getByTestId('signals-annotations')
    expect(within(annotations).getByText('Début de série · 0:00')).toBeInTheDocument()
    expect(within(annotations).getByText('Note · 1:52')).toBeInTheDocument()

    // Le plot du canal 1 reçoit les phases du run et les annotations parsées.
    const props = plotRegistry.get('signals-plot-1')
    expect(props?.phases).toEqual([
      { startS: 2.5, endS: 6.75 },
      { startS: 10.2, endS: 14.9 },
    ])
    expect(props?.annotations).toEqual([
      { kind: 'set_start', offsetS: 0, text: '' },
      { kind: 'note', offsetS: 112, text: 'Pause' },
    ])
    // Pas de `repetition_times` dans le run → pas de marqueurs (rien n’est inventé).
    expect(props?.reps).toBeUndefined()
  })
})

describe('SignalsTab — export PNG', () => {
  it('compose les plots visibles et télécharge un fichier nommé depuis le titre', async () => {
    const user = userEvent.setup()
    const session = makeSession({
      exercise: { id: 'ex-1', name: 'Développé couché', movement_type: 'compound' },
    })
    server.use(signalsHandler(emgOnlyPayload), runHandler)
    renderTab(session)
    await screen.findAllByTestId('signal-plot')

    await user.click(screen.getByTestId('signals-export'))

    expect(exportCalls).toHaveLength(1)
    expect(exportCalls[0]).toEqual({
      panelCount: 2,
      title: 'Développé couché',
      filename: 'developpe-couche.png',
    })
  })
})

describe('SignalsTab — affichage en direct (enregistrement)', () => {
  /** Séance `recording` démarrée il y a `agoMs` : l'écoulé murale ≈ borne haute. */
  function makeRecordingSession(agoMs = 30_000): SessionDetail {
    return makeSession({
      status: 'recording',
      started_at: new Date(Date.now() - agoMs).toISOString(),
      ended_at: null,
    })
  }

  /**
   * Handler signaux capturant les fenêtres réellement requêtées. L'aperçu global
   * (minimap) frappe la MÊME URL avec `max_points=400` : les assertions ne
   * regardent que la requête de la fenêtre principale (`max_points=1000`,
   * `DEFAULT_MAX_POINTS` — le plot mocké ne déclenche jamais `onResize`).
   */
  function recordingHandler(
    payload: Record<string, unknown>,
    requests: Array<{ start: number; end: number; maxPoints: number }>,
  ) {
    return http.get(SIGNALS_URL, ({ request }) => {
      const url = new URL(request.url)
      requests.push({
        start: Number(url.searchParams.get('start')),
        end: Number(url.searchParams.get('end')),
        maxPoints: Number(url.searchParams.get('max_points')),
      })
      return HttpResponse.json(payload)
    })
  }

  /** Fenêtres requêtées par la requête principale (aperçu global exclu). */
  function mainWindows(requests: ReadonlyArray<{ start: number; end: number; maxPoints: number }>) {
    return requests.filter((entry) => entry.maxPoints === 1000)
  }

  const connectedRealtime: UseSessionEventsResult = {
    status: 'connected',
    fallbackActive: false,
    lastEvent: null,
  }

  it('badge « en direct » + axe figé sur [0, 30 s] quand l’écoulé est plus court', async () => {
    const requests: Array<{ start: number; end: number; maxPoints: number }> = []
    server.use(recordingHandler(emgOnlyPayload, requests), runHandler)
    renderTab(makeRecordingSession(10_000), connectedRealtime)

    await screen.findAllByTestId('signal-plot')
    expect(screen.getByTestId('signals-live-badge')).toHaveTextContent('En direct')

    // Écoulé (~10 s) < largeur live : la fenêtre défilante est FIGÉE sur
    // [0, 30] — aucun rescaling ne « vibre » le tracé, et la requête va
    // au-delà de la donnée (fixtures : 0–1,5 s) pour découvrir les blocs
    // suivants (le backend clampe à la donnée réelle).
    const last = mainWindows(requests).at(-1)
    expect(last?.start).toBe(0)
    expect(last?.end).toBe(30)

    // La fenêtre AFFICHÉE est la fenêtre live (largeur constante), pas
    // l'étendue des données.
    expect(screen.getByTestId('signals-range')).toHaveTextContent('0:00–0:30')
  })

  it('au-delà de 30 s : la fenêtre glisse d’1 s par pas, largeur constante', async () => {
    vi.useFakeTimers()
    try {
      const requests: Array<{ start: number; end: number; maxPoints: number }> = []
      server.use(recordingHandler(emgOnlyPayload, requests), runHandler)
      // Horloge figée : écoulé = 100 s → fenêtre live = [70, 100] (requête
      // immédiate : `useDebouncedValue` initialise avec la première valeur).
      renderTab(makeRecordingSession(100_000), connectedRealtime)
      await act(() => vi.advanceTimersByTimeAsync(400))
      expect(mainWindows(requests).at(-1)).toMatchObject({ start: 70, end: 100 })

      // Pas live (1 s) + anti-rebond (150 ms) : la fenêtre GLISSE — largeur
      // toujours 30 s. C'est le comportement « temps réel » sans rescaling par
      // lot (l'ancienne fenêtre suivait l'étendue des données et vibrait à
      // chaque ingestion). Avancement par petits pas avec flush `act` entre
      // chacun : sous faux timers, le rendu différé du scheduler React ne
      // committe qu'au flush, qui reprogramme ensuite le debounce — un seul
      // grand avancement le planterait après la fin du temps.
      for (let step = 0; step < 15; step += 1) {
        await act(() => vi.advanceTimersByTimeAsync(100))
      }
      const second = mainWindows(requests).at(-1)
      expect(second).toMatchObject({ start: 71, end: 101 })
      expect(second!.end - second!.start).toBe(30)
    } finally {
      vi.useRealTimers()
    }
  })

  it('sans bloc reçu : état « en attente des premiers blocs » (rien d’inventé)', async () => {
    server.use(signalsHandler({ session_id: SESSION_ID, streams: [] }), runHandler)
    renderTab(makeRecordingSession(), connectedRealtime)

    const waiting = await screen.findByTestId('signals-waiting-first-data')
    expect(within(waiting).getByText('En attente des premiers blocs…')).toBeInTheDocument()
    expect(screen.queryByTestId('signal-plot')).not.toBeInTheDocument()
  })

  it('zoom manuel fige le suivi ; « réinitialiser » le relance sur l’écoulé', async () => {
    const requests: Array<{ start: number; end: number; maxPoints: number }> = []
    server.use(recordingHandler(emgOnlyPayload, requests), runHandler)
    renderTab(makeRecordingSession(30_000), connectedRealtime)
    await screen.findAllByTestId('signal-plot')

    // Pan/zoom du plot (mock : props enregistrées) → inspection figée.
    const props = plotRegistry.get('signals-plot-1')
    act(() => {
      ;(props?.onWindowChange as (w: { startS: number; endS: number }) => void)({
        startS: 0.2,
        endS: 0.8,
      })
    })
    await waitFor(() => {
      const last = mainWindows(requests).at(-1)
      expect(last?.start).toBe(0.2)
      expect(last?.end).toBe(0.8)
    })

    // Réinitialiser → le suivi live reprend (requête = écoulé ≈ 30 s).
    act(() => {
      ;(props?.onReset as () => void)()
    })
    await waitFor(() => {
      const last = mainWindows(requests).at(-1)
      expect(last?.end).toBeGreaterThanOrEqual(25)
    })
  })

  it('WebSocket indisponible : badge « interrogation (repli) »', async () => {
    server.use(signalsHandler(emgOnlyPayload), runHandler)
    renderTab(makeRecordingSession(), {
      status: 'unavailable',
      fallbackActive: true,
      lastEvent: null,
    })

    await screen.findAllByTestId('signal-plot')
    expect(screen.getByTestId('signals-live-badge')).toHaveTextContent('Interrogation (repli)')
  })

  it('séance terminée : pas de badge live, requête sur la durée de séance', async () => {
    const requests: Array<{ start: number; end: number; maxPoints: number }> = []
    server.use(recordingHandler(emgOnlyPayload, requests), runHandler)
    renderTab(makeSession(), connectedRealtime)

    await screen.findAllByTestId('signal-plot')
    expect(screen.queryByTestId('signals-live-badge')).not.toBeInTheDocument()
    // Séance terminée (42 min) : la fenêtre figée = durée de séance, pas d'écoulé.
    const last = mainWindows(requests).at(-1)
    expect(last?.start).toBe(0)
    expect(last?.end).toBe(42 * 60)
  })
})
