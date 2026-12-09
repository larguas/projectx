/**
 * F12 — Onglet « Signaux » du détail de séance (brief C).
 *
 * Assemblage des couches déjà testées : `useSignalWindow` (séries décimées par
 * fenêtre), `SignalPlot` (wrapper uPlot), `Minimap` (aperçu global) et
 * `exportPng.ts` (export PNG). Le modèle d'affichage est construit ici à partir
 * du détail de séance (libellés muscle + côté, couleurs palette F03) et de la
 * réponse décimée (types de données, unités, séries). Rien n'est recalculé :
 * les phases d'activation et les répétitions proviennent du run d'analyse
 * courant (`useCurrentRun`), les annotations du détail de séance.
 *
 * États : enregistrement EN COURS → affichage en direct (la fenêtre suit la
 * croissance des données, badge « en direct »/« repli », zoom manuel fige le
 * suivi — correction 23 + live) ; séance non consultable (statut ou 409
 * `session_not_completed`) → état vide honnête ; aucun stream renvoyé →
 * « aucun signal » ; canal déclaré absent de la réponse → état partiel par
 * canal ; autre erreur → `ErrorState`.
 */
import { Download } from 'lucide-react'
import type { TFunction } from 'i18next'
import { useTranslation } from 'react-i18next'
import * as React from 'react'

import type { components } from '@/api/schema'
import { ApiError } from '@/api/client'
import { EmptyState } from '@/components/EmptyState'
import { ErrorState } from '@/components/ErrorState'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Skeleton } from '@/components/ui/skeleton'

import { cn } from '@/lib/utils'

import { useCurrentRun } from '@/features/analytics/hooks'
import type { UseSessionEventsResult } from '@/features/realtime/hooks'
import type { SessionChannel, SessionDetailData } from '@/features/sessions/sessionApi'

import { Minimap, type MinimapChannel } from './Minimap'
import { PlotResizer, readStoredPlotHeight } from './PlotResizer'
import { SignalPlot } from './SignalPlot'
import { composePanels, downloadCanvas, type PngPanel } from './exportPng'
import { useChartTheme } from '../../lib/chart-theme'
import { useSignalWindow } from './useSignalWindow'
import type {
  ActivationPhase,
  AnnotationMarker,
  RepetitionMarker,
  SessionSignals,
  SignalChannelSeries,
  SignalOverlayChannel,
  SignalStream,
  SignalWindow,
} from './types'

export interface SignalsTabProps {
  sessionId: string
  session: SessionDetailData
  /**
   * État temps réel de la séance (badge « en direct »/« repli » + polling de
   * repli pendant l'enregistrement). Optionnel : sans lui, l'onglet reste en
   * mode « figé » (chargement manuel + invalidations WS si montées ailleurs).
   */
  realtime?: UseSessionEventsResult
}

/** Durée minimale de la fenêtre (secondes) — fenêtre initiale et dérivée. */
const MIN_DURATION_S = 1
/** `max_points` tant que la largeur des panneaux est inconnue (≈ 2 × 500 px). */
const DEFAULT_MAX_POINTS = 1000
/** Résolution basse de l'aperçu global (toute la séance, budget modeste). */
const OVERVIEW_MAX_POINTS = 400
/** Intervalle de revalidation (ms) du REPLI HTTP pendant l'enregistrement. */
const LIVE_FALLBACK_INTERVAL_MS = 3000
/** Fréquence (ms) du pas de l'étendue « live » : écoulé depuis le début. */
const LIVE_TICK_MS = 1000
/**
 * Largeur (s) de la fenêtre défilante pendant l'enregistrement. Largeur
 * CONSTANTE : l'axe uPlot ne se rescale jamais batch après batch (plus de
 * « vibration » du tracé) — il reste figé pendant les `LIVE_WINDOW_S` premières
 * secondes, puis glisse d'1 s par pas.
 */
const LIVE_WINDOW_S = 30
/** Types de données connus, dans l'ordre d'affichage (EMG avant IMU). */
const DATA_TYPE_ORDER: readonly string[] = [
  'emg_raw',
  'emg_rectified',
  'emg_envelope',
  'imu_accel',
  'imu_gyro',
]
/** Types d'annotations acceptés (filtre défensif du détail de séance). */
const ANNOTATION_KINDS: ReadonlySet<string> = new Set([
  'set_start',
  'set_end',
  'rep_start',
  'rep_end',
  'note',
  'artifact',
  'sync_pulse',
])

/** Canal d'un panneau : identifiant stable + apparence + repère vers la série. */
interface PanelChannel {
  /** Clé stable (sélecteur, testid) : `ch-<n>` déclaré, `raw-<type>-<i>` sinon. */
  key: string
  /** Numéro de canal de séance (`null` pour un flux non déclaré, ex. IMU). */
  channelNumber: number | null
  /** Index du canal dans le flux de réponse (flux non déclarés uniquement). */
  rawIndex?: number
  dataType: string
  /** Libellé localisé (muscle + côté, ou type de donnée pour les flux bruts). */
  label: string
  /** Index de couleur 0–7 → token `--chart-{index+1}` (stable entre rendus). */
  colorIndex: number
}

/** Panneau = un type de donnée (couche) et ses canaux, dans l'ordre de la séance. */
interface Panel {
  dataType: string
  /** Libellé localisé de la couche (`signals.dataTypes.<type>`). */
  label: string
  units: string
  sampleRate: number | null
  channels: PanelChannel[]
}

/** Durée de la séance en secondes (`started_at` → `ended_at`), clampée ≥ 1 s. */
export function sessionDurationS(session: SessionDetailData): number | null {
  if (!session.started_at || !session.ended_at) return null
  const start = Date.parse(session.started_at)
  const end = Date.parse(session.ended_at)
  if (!Number.isFinite(start) || !Number.isFinite(end)) return null
  const duration = (end - start) / 1000
  return Number.isFinite(duration) && duration > 0 ? Math.max(MIN_DURATION_S, duration) : null
}

/**
 * Secondes écoulées depuis le début de séance (0 si inconnu) — borne haute de
 * l'étendue des données pendant l'enregistrement : les blocs ingérés ne
 * peuvent pas dépasser l'écoulé murale. Le backend clampe à la donnée réelle.
 */
export function elapsedSinceStartS(session: SessionDetailData, nowMs: number): number {
  if (!session.started_at) return 0
  const start = Date.parse(session.started_at)
  if (!Number.isFinite(start)) return 0
  return Math.max(0, (nowMs - start) / 1000)
}

/** Format numérique `m:ss` (pas de chaîne i18n). */
export function formatMSS(seconds: number): string {
  const total = Math.max(0, Math.round(seconds))
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`
}

/**
 * Annotations du détail de séance → marqueurs temporels (secondes). Parsing
 * défensif : `kind` inconnu ou `offset_ms` invalide → écarté, jamais inventé.
 */
export function parseAnnotationMarkers(
  raw: readonly Record<string, unknown>[],
): AnnotationMarker[] {
  const out: AnnotationMarker[] = []
  for (const entry of raw) {
    if (!entry || typeof entry !== 'object') continue
    const kind = entry.kind
    const offsetMs = entry.offset_ms
    if (typeof kind !== 'string' || !ANNOTATION_KINDS.has(kind)) continue
    if (typeof offsetMs !== 'number' || !Number.isFinite(offsetMs) || offsetMs < 0) continue
    out.push({
      kind,
      offsetS: offsetMs / 1000,
      text: typeof entry.text === 'string' ? entry.text : '',
    })
  }
  return out.sort((a, b) => a.offsetS - b.offsetS)
}

/**
 * Phases d'activation par canal (`metric='activation'`, `scope='session'`) —
 * uniquement ce que le run fournit (`result.phases: [[t0, t1], …]` en secondes).
 */
export function activationPhasesByChannel(
  results: readonly components['schemas']['AnalyticsResult'][],
): Record<number, ActivationPhase[]> {
  const byChannel: Record<number, ActivationPhase[]> = {}
  for (const result of results) {
    if (result.metric !== 'activation' || result.scope !== 'session') continue
    // `Number.isInteger` n'a pas de type guard : `typeof` d'abord (le narrowing
    // local survit à la boucle imbriquée, contrairement à l'accès de propriété).
    const channelId = result.channel_id
    if (typeof channelId !== 'number' || !Number.isInteger(channelId)) continue
    const detail: unknown = result.result
    if (!detail || typeof detail !== 'object') continue
    const rawPhases = (detail as Record<string, unknown>).phases
    if (!Array.isArray(rawPhases)) continue
    const phases: ActivationPhase[] = []
    for (const phase of rawPhases) {
      if (!Array.isArray(phase)) continue
      const startS = typeof phase[0] === 'number' && Number.isFinite(phase[0]) ? phase[0] : null
      const endS = typeof phase[1] === 'number' && Number.isFinite(phase[1]) ? phase[1] : null
      if (startS !== null && endS !== null && endS > startS) phases.push({ startS, endS })
    }
    if (phases.length > 0) byChannel[channelId] = phases
  }
  return byChannel
}

/** Répétitions détectées (`metric='repetition_count'`, `result.repetition_times`). */
export function repetitionMarkers(
  results: readonly components['schemas']['AnalyticsResult'][],
): RepetitionMarker[] {
  for (const result of results) {
    if (result.metric !== 'repetition_count' || result.scope !== 'session') continue
    const detail: unknown = result.result
    if (!detail || typeof detail !== 'object') continue
    const times = (detail as Record<string, unknown>).repetition_times
    if (!Array.isArray(times)) continue
    return times
      .filter((t): t is number => typeof t === 'number' && Number.isFinite(t) && t >= 0)
      .map((timeS, index) => ({ index: index + 1, timeS }))
  }
  return []
}

/**
 * Série normalisée (÷ max |valeur| du canal) : amplitudes comparables entre
 * canaux, valeurs absolues perdues (avertissement localisé côté UI). Série vide
 * ou plate → renvoyée telle quelle / `null`.
 */
export function normalizeSeries(series: SignalChannelSeries | null): SignalChannelSeries | null {
  if (!series || series.times.length === 0) return null
  let peak = 0
  for (let i = 0; i < series.min.length; i += 1) {
    peak = Math.max(peak, Math.abs(series.min[i]), Math.abs(series.max[i]))
  }
  if (!(peak > 0)) return series
  const scale = 1 / peak
  return { ...series, min: series.min.map((v) => v * scale), max: series.max.map((v) => v * scale) }
}

/** Min/max d'une série sur toute la fenêtre (boucle unique, pas de spread). */
function seriesExtremes(series: SignalChannelSeries): { min: number; max: number } | null {
  if (series.times.length === 0) return null
  let min = Infinity
  let max = -Infinity
  for (let i = 0; i < series.min.length; i += 1) {
    if (series.min[i] < min) min = series.min[i]
    if (series.max[i] > max) max = series.max[i]
  }
  return Number.isFinite(min) && Number.isFinite(max) ? { min, max } : null
}

/** Libellé d'affichage d'un canal déclaré : muscle + côté (`na` → muscle seul). */
function channelDisplayLabel(channel: SessionChannel, t: TFunction): string {
  return channel.side === 'na'
    ? channel.muscle.name
    : `${channel.muscle.name} — ${t(`analytics.side.${channel.side}`)}`
}

/** Libellé localisé d'une couche (type de donnée inconnu → valeur brute). */
function layerLabel(dataType: string, t: TFunction): string {
  return t(`signals.dataTypes.${dataType}`, { defaultValue: dataType })
}

/**
 * Panneaux d'affichage : un par type de donnée présent (réponse OU canaux
 * déclarés), EMG avant IMU. Les canaux déclarés gardent leur libellé muscle +
 * côté et une couleur palette stable ; les flux non déclarés (ex. IMU sans
 * numéro) reçoivent le libellé de la couche.
 */
export function buildPanels(
  session: SessionDetailData,
  data: SessionSignals | null,
  t: TFunction,
): Panel[] {
  const responseByType = new Map<string, SignalStream>()
  if (data) {
    for (const stream of data.streams) {
      if (!responseByType.has(stream.dataType)) responseByType.set(stream.dataType, stream)
    }
  }

  const types = new Set<string>()
  for (const channel of session.channels) types.add(channel.data_type)
  if (data) for (const stream of data.streams) types.add(stream.dataType)
  const ordered = [
    ...DATA_TYPE_ORDER.filter((dataType) => types.has(dataType)),
    ...[...types].filter((dataType) => !DATA_TYPE_ORDER.includes(dataType)).sort(),
  ]

  // Couleur stable : index du canal dans la liste déclarée de la séance.
  const colorIndexById = new Map<string, number>()
  session.channels.forEach((channel, index) => colorIndexById.set(channel.id, index))

  return ordered.map((dataType) => {
    const stream = responseByType.get(dataType) ?? null
    const declared = session.channels.filter((channel) => channel.data_type === dataType)
    const channels: PanelChannel[] = declared.map((channel) => ({
      key: `ch-${channel.channel_id}`,
      channelNumber: channel.channel_id,
      dataType,
      label: channelDisplayLabel(channel, t),
      colorIndex: colorIndexById.get(channel.id) ?? 0,
    }))

    // Flux non déclarés dans la séance (ex. IMU sans numéro de canal).
    if (stream) {
      const declaredNumbers = new Set(declared.map((channel) => channel.channel_id))
      stream.channels.forEach((series, index) => {
        if (series.channel !== null && declaredNumbers.has(series.channel)) return
        channels.push({
          key: `raw-${dataType}-${index}`,
          channelNumber: series.channel,
          rawIndex: index,
          dataType,
          label: layerLabel(dataType, t),
          colorIndex: declared.length + index,
        })
      })
    }

    return {
      dataType,
      label: layerLabel(dataType, t),
      units: stream?.units ?? '',
      sampleRate: stream?.sampleRate ?? null,
      channels,
    }
  })
}

/** Série d'un canal dans la fenêtre courante (`null` = absent de la réponse). */
function findSeries(
  stream: SignalStream | undefined,
  channel: PanelChannel,
): SignalChannelSeries | null {
  if (!stream) return null
  if (channel.rawIndex !== undefined) return stream.channels[channel.rawIndex] ?? null
  if (channel.channelNumber === null) return null
  return stream.channels.find((s) => s.channel === channel.channelNumber) ?? null
}

/** Id stable du plot (export PNG, tests) : numéro déclaré ou type + index brut. */
function plotIdFor(channel: PanelChannel): string {
  return channel.channelNumber !== null
    ? `signals-plot-${channel.channelNumber}`
    : `signals-plot-${channel.dataType}-${channel.rawIndex ?? 0}`
}

/** Constantes de référence stables (pas de re-rendu inutile). */
const EMPTY_SET: ReadonlySet<string> = new Set()
const EMPTY_RESULTS: readonly components['schemas']['AnalyticsResult'][] = []
const EMPTY_PHASES: readonly ActivationPhase[] = []
const EMPTY_OVERLAY_CHANNELS: readonly SignalOverlayChannel[] = []
/** Id stable du plot unique en mode superposé (export PNG, tests). */
const OVERLAY_PLOT_ID = 'signals-plot-overlay'

/** 409 `session_not_completed` → état vide honnête (les signaux exigent une séance terminée). */
export function isNotCompletedError(error: unknown): boolean {
  return error instanceof ApiError && error.status === 409 && error.code === 'session_not_completed'
}

/** Nom de fichier d'export depuis le titre de la séance (ASCII, sans accents ni espaces). */
export function slugify(text: string): string {
  const slug = text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
  return slug || 'signals'
}

/** Format numérique du résumé accessible (précision adaptative ; pas de chaîne i18n). */
function formatValue(value: number): string {
  const abs = Math.abs(value)
  const decimals = abs >= 100 ? 0 : abs >= 1 ? 1 : 2
  return value.toFixed(decimals)
}

/** Flux indexés par type de donnée (le premier gagne s'il y en a plusieurs). */
function streamMap(data: SessionSignals | null): Map<string, SignalStream> {
  const map = new Map<string, SignalStream>()
  if (data) {
    for (const stream of data.streams) {
      if (!map.has(stream.dataType)) map.set(stream.dataType, stream)
    }
  }
  return map
}

export function SignalsTab({ sessionId, session, realtime }: SignalsTabProps) {
  const { t } = useTranslation()
  const theme = useChartTheme()

  // --- Fenêtre visible et résolution ----------------------------------------
  const isRecording = session.status === 'recording'
  const durationS = React.useMemo(() => sessionDurationS(session), [session])
  const [window, setWindow] = React.useState<SignalWindow>(() => ({
    startS: 0,
    endS: durationS ?? MIN_DURATION_S,
  }))
  const [maxPoints, setMaxPoints] = React.useState(DEFAULT_MAX_POINTS)
  /**
   * Hauteur des panneaux de signal (préférence d'interface, mémorisée) —
   * ajustable par la poignée `PlotResizer` sous chaque panneau.
   */
  const [plotHeight, setPlotHeight] = React.useState(readStoredPlotHeight)
  /**
   * Zoom/pan manuel : la fenêtre affichée ne suit plus la croissance des
   * données (« inspection figée »). Le bouton « Réinitialiser » relance le suivi.
   */
  const [userAdjusted, setUserAdjusted] = React.useState(false)

  /** Largeur réelle du plot → max_points ≈ 2 × largeur (clampée 100–4000). */
  const handleResize = React.useCallback((widthPx: number) => {
    setMaxPoints(Math.max(100, Math.min(4000, Math.round(widthPx * 2))))
  }, [])

  // --- Suivi en direct (pendant l'enregistrement) ----------------------------
  // La requête fenêtre ne renvoie que les données dans la fenêtre demandée :
  // pour découvrir les blocs ingérés, la requête doit couvrir une étendue
  // AU-DELÀ de la connue. L'écoulé depuis le début de séance est cette borne
  // haute (la donnée ne peut pas la dépasser), avancé par un pas d'1 s ; le
  // backend clampe aux données réelles.
  const [liveNowMs, setLiveNowMs] = React.useState(() => Date.now())
  React.useEffect(() => {
    if (!isRecording) return
    // `setInterval` nu : l'identifiant global `window` est ombré par l'état
    // `window` (fenêtre visible) de cet onglet.
    const id = setInterval(() => setLiveNowMs(Date.now()), LIVE_TICK_MS)
    return () => clearInterval(id)
  }, [isRecording])

  const fallbackActive = realtime?.fallbackActive ?? false
  const liveConnected = realtime?.status === 'connected' && !fallbackActive
  // Repli : interrogation périodique uniquement si le WebSocket de séance est
  // indisponible ; en temps réel, `ingestion.progress` / `session.status_changed`
  // invalident la requête (≤ 4/s via le throttle — mirror du bandeau).
  const liveRefetchInterval = isRecording && fallbackActive ? LIVE_FALLBACK_INTERVAL_MS : false

  const followLive = isRecording && !userAdjusted
  const elapsedS = React.useMemo(() => elapsedSinceStartS(session, liveNowMs), [session, liveNowMs])
  /**
   * Fenêtre LIVE défilante, ancrée sur l'écoulé (pas d'1 s) : largeur constante
   * `LIVE_WINDOW_S`. Pendant les premières `LIVE_WINDOW_S` secondes l'axe est
   * figé sur `[0, W]` (le signal pousse vers la droite, aucun rescaling) ;
   * ensuite la fenêtre glisse sans jamais changer de largeur.
   *
   * Avant : la fenêtre affichée suivait l'étendue des DONNÉES (borne haute qui
   * saute à chaque lot ingéré) pendant que la requête avançait à 1 Hz — les
   * deux se désynchronisaient et l'axe uPlot se rescalait par lots (« vibration »).
   */
  const liveWindow = React.useMemo<SignalWindow>(() => {
    const endS = Math.max(elapsedS, LIVE_WINDOW_S)
    return { startS: endS - LIVE_WINDOW_S, endS }
  }, [elapsedS])
  /**
   * Fenêtre REQUÊTÉE : défilante en live, fenêtre utilisateur sinon — UNE seule
   * source pour la requête et l'affichage (plus de désynchronisation). Mémoïsée :
   * une identité neuve à chaque rendu relancerait en boucle l'anti-rebond de
   * `useSignalWindow` (objets égaux mais non identiques).
   */
  const requestWindow = React.useMemo<SignalWindow>(
    () => (followLive ? liveWindow : window),
    [followLive, liveWindow, window],
  )
  /** Fenêtre AFFICHÉE (axe du plot, minimap, plage) : défilante en live. */
  const displayWindow = followLive ? liveWindow : window

  const signalsQuery = useSignalWindow(sessionId, requestWindow, maxPoints, {
    refetchInterval: liveRefetchInterval,
  })
  const data = signalsQuery.data ?? null

  // Étendue totale (minimap + clamp du pan/zoom) : durée de séance ∪ données réelles.
  const fullRange = React.useMemo<SignalWindow>(() => {
    const base: SignalWindow = { startS: 0, endS: durationS ?? MIN_DURATION_S }
    if (!data) return base
    let startS = base.startS
    let endS = base.endS
    for (const stream of data.streams) {
      for (const channel of stream.channels) {
        if (channel.startS === null || channel.endS === null) continue
        startS = Math.min(startS, channel.startS)
        endS = Math.max(endS, channel.endS)
      }
    }
    return { startS, endS }
  }, [durationS, data])

  // Fin d'enregistrement : le mode live cède la place — le suivi reprend sur
  // l'étendue pleine séance (le détail peut encore se rafraîchir après).
  const wasRecordingRef = React.useRef(isRecording)
  React.useEffect(() => {
    if (wasRecordingRef.current && !isRecording) setUserAdjusted(false)
    wasRecordingRef.current = isRecording
  }, [isRecording])

  // L'état `window` couvre l'étendue réelle des données : c'est la fenêtre
  // AFFICHÉE dès que le suivi live s'arrête (fin d'enregistrement, inspection
  // manuelle). En suivi live, l'affichage utilise `liveWindow` (défilante) —
  // cet état reste à jour en coulisses pour la reprise. Aucun écrasement d'un
  // zoom manuel (`userAdjusted`) ; « Réinitialiser » repasse en suivi. La garde
  // de couverture évite les boucles (même valeur → même état).
  React.useEffect(() => {
    if (userAdjusted) return
    setWindow((prev) =>
      prev.startS <= fullRange.startS && prev.endS >= fullRange.endS ? prev : fullRange,
    )
  }, [userAdjusted, fullRange])

  /** Pan/zoom manuel : fige le suivi live (« inspection »). */
  const handleWindowChange = React.useCallback((next: SignalWindow) => {
    setUserAdjusted(true)
    setWindow(next)
  }, [])

  /** Réinitialiser : adopte l'étendue réelle des données et relit le suivi live. */
  const handleReset = React.useCallback(() => {
    setUserAdjusted(false)
    setWindow(fullRange)
  }, [fullRange])

  // --- Sélection des canaux / couches ---------------------------------------
  const [overlay, setOverlay] = React.useState(false)
  const [normalize, setNormalize] = React.useState(false)
  const [hiddenKeys, setHiddenKeys] = React.useState<ReadonlySet<string>>(EMPTY_SET)

  const toggleKey = React.useCallback((key: string) => {
    setHiddenKeys((prev) => {
      const next = new Set(prev)
      if (next.has(key)) next.delete(key)
      else next.add(key)
      return next
    })
  }, [])

  /** Affiche/masque une couche entière (type de donnée). */
  const togglePanel = React.useCallback((panel: Panel) => {
    setHiddenKeys((prev) => {
      const next = new Set(prev)
      const keys = panel.channels.map((channel) => channel.key)
      const allVisible = keys.every((key) => !next.has(key))
      for (const key of keys) {
        if (allVisible) next.add(key)
        else next.delete(key)
      }
      return next
    })
  }, [])

  // --- Données : fenêtre, aperçu global, run d'analyse, annotations -----------
  const overviewQuery = useSignalWindow(sessionId, fullRange, OVERVIEW_MAX_POINTS)
  const runQuery = useCurrentRun(sessionId)
  const runResults = React.useMemo(() => runQuery.data?.results ?? EMPTY_RESULTS, [runQuery.data])

  /** Phases d'activation par canal — uniquement ce que le run courant fournit. */
  const phasesByChannel = React.useMemo(() => activationPhasesByChannel(runResults), [runResults])
  /** Répétitions détectées (peut être vide : rien n'est inventé). */
  const reps = React.useMemo(() => repetitionMarkers(runResults), [runResults])
  /** Annotations de la séance → marqueurs temporels (parsing défensif). */
  const annotations = React.useMemo(
    () => parseAnnotationMarkers(session.annotations),
    [session.annotations],
  )

  // --- Modèle d'affichage -----------------------------------------------------
  const panels = React.useMemo(() => buildPanels(session, data, t), [session, data, t])
  const streamByType = React.useMemo(() => streamMap(data), [data])
  const overviewStreamByType = React.useMemo(
    () => streamMap(overviewQuery.data ?? null),
    [overviewQuery.data],
  )

  const colorFor = React.useCallback(
    (channel: PanelChannel) => theme.categorical[channel.colorIndex % theme.categorical.length],
    [theme],
  )

  /** Canaux visibles (ordre d'affichage) + série de la fenêtre courante. */
  const visibleChannels = React.useMemo(() => {
    const out: Array<{ panel: Panel; channel: PanelChannel; series: SignalChannelSeries | null }> =
      []
    for (const panel of panels) {
      const stream = streamByType.get(panel.dataType)
      for (const channel of panel.channels) {
        if (hiddenKeys.has(channel.key)) continue
        out.push({ panel, channel, series: findSeries(stream, channel) })
      }
    }
    return out
  }, [panels, streamByType, hiddenKeys])

  /** Séries du plot superposé (normalisées si demandé — ÷ max par canal). */
  const overlayChannels = React.useMemo<readonly SignalOverlayChannel[]>(() => {
    if (!overlay) return EMPTY_OVERLAY_CHANNELS
    return visibleChannels.map(({ channel, series }) => ({
      id: channel.key,
      label: channel.label,
      color: colorFor(channel),
      series: normalize ? normalizeSeries(series) : series,
    }))
  }, [overlay, visibleChannels, normalize, colorFor])

  /** Unités du plot superposé : seulement si toutes les couches visibles sont homogènes. */
  const overlayUnits = React.useMemo(() => {
    if (visibleChannels.length === 0) return undefined
    const firstType = visibleChannels[0].panel.dataType
    return visibleChannels.every(({ panel }) => panel.dataType === firstType)
      ? visibleChannels[0].panel.units || undefined
      : undefined
  }, [visibleChannels])

  /** Phases d'activation du plot superposé : union des canaux visibles (dédupliquée). */
  const overlayPhases = React.useMemo(() => {
    if (!overlay) return EMPTY_PHASES
    const seen = new Set<string>()
    const out: ActivationPhase[] = []
    for (const { channel } of visibleChannels) {
      if (channel.channelNumber === null) continue
      for (const phase of phasesByChannel[channel.channelNumber] ?? []) {
        const key = `${phase.startS}:${phase.endS}`
        if (!seen.has(key)) {
          seen.add(key)
          out.push(phase)
        }
      }
    }
    return out.sort((a, b) => a.startS - b.startS)
  }, [overlay, visibleChannels, phasesByChannel])

  /** Séries basse résolution (toute la séance) pour la minimap. */
  const minimapChannels = React.useMemo(() => {
    const out: MinimapChannel[] = []
    for (const { channel } of visibleChannels) {
      const stream = overviewStreamByType.get(channel.dataType)
      const series = findSeries(stream, channel)
      if (!series || series.times.length === 0) continue
      out.push({ label: channel.label, color: colorFor(channel), series })
    }
    return out
  }, [visibleChannels, overviewStreamByType, colorFor])

  /** Résumé accessible : par canal visible, min/max/unités/durée de la fenêtre. */
  const summaryParts = React.useMemo(() => {
    const parts: string[] = []
    const windowDuration = formatMSS(displayWindow.endS - displayWindow.startS)
    for (const { panel, channel, series } of visibleChannels) {
      const extremes = series ? seriesExtremes(series) : null
      if (!extremes) continue
      parts.push(
        t('signals.summary.channel', {
          label: channel.label,
          min: formatValue(extremes.min),
          max: formatValue(extremes.max),
          unitsPart: panel.units ? t('signals.summary.unitsPart', { units: panel.units }) : '',
          duration: windowDuration,
        }),
      )
    }
    return parts
  }, [visibleChannels, displayWindow, t])

  /** Indicateur de résolution : buckets renvoyés (première série non vide). */
  const resolutionN = React.useMemo(() => {
    for (const { series } of visibleChannels) {
      if (series && series.times.length > 0) return series.nPoints
    }
    return null
  }, [visibleChannels])

  /** Au moins une série non vide — en live : premier bloc pas encore reçu. */
  const hasAnySeries = React.useMemo(
    () =>
      data?.streams.some((stream) => stream.channels.some((channel) => channel.times.length > 0)) ??
      false,
    [data],
  )

  // --- Export PNG ---------------------------------------------------------------
  const sessionTitle =
    session.exercise?.name ?? session.workout?.name ?? t('sessions.detail.tabs.signals')

  const handleExport = React.useCallback(() => {
    const pngPanels: PngPanel[] = []
    if (overlay) {
      const canvas = document.getElementById(OVERLAY_PLOT_ID)
      if (canvas instanceof HTMLCanvasElement && visibleChannels.length > 0) {
        pngPanels.push({
          canvas,
          label: visibleChannels.map(({ channel }) => channel.label).join(', '),
          color: theme.categorical[0],
        })
      }
    } else {
      for (const { channel } of visibleChannels) {
        const canvas = document.getElementById(plotIdFor(channel))
        if (canvas instanceof HTMLCanvasElement) {
          pngPanels.push({ canvas, label: channel.label, color: colorFor(channel) })
        }
      }
    }
    if (pngPanels.length === 0) return
    const composed = composePanels(pngPanels, { title: sessionTitle })
    downloadCanvas(composed, `${slugify(sessionTitle)}.png`)
  }, [overlay, visibleChannels, theme, colorFor, sessionTitle])

  /** Toutes les clés de canaux (bouton « Aucun »). */
  const allKeys = React.useMemo(
    () => new Set(panels.flatMap((panel) => panel.channels.map((channel) => channel.key))),
    [panels],
  )

  // --- États globaux ---------------------------------------------------------------
  const notCompleted = signalsQuery.isError && isNotCompletedError(signalsQuery.error)

  if (notCompleted) {
    return (
      <section data-testid="signals-tab" className="space-y-6">
        <EmptyState
          data-testid="signals-empty-not-completed"
          title={t('signals.states.notCompletedTitle')}
          message={t('signals.states.notCompletedMessage')}
        />
      </section>
    )
  }

  if (signalsQuery.isError) {
    return (
      <section data-testid="signals-tab" className="space-y-6">
        <ErrorState data-testid="signals-error" onRetry={() => void signalsQuery.refetch()} />
      </section>
    )
  }

  if (!data) {
    // Premier chargement : squelettes (un par canal déclaré + minimap). Les zooms
    // suivants conservent les données précédentes (`keepPreviousData`) : pas de
    // retour à zéro, l'indicateur discret est `isFetching` (prop `loading`).
    return (
      <section data-testid="signals-tab" className="space-y-6">
        <div data-testid="signals-skeleton" aria-busy="true" className="space-y-4">
          {panels.map((panel) => (
            <div key={panel.dataType} className="space-y-2">
              <Skeleton className="h-5 w-40" />
              {panel.channels.map((channel) => (
                <Skeleton key={channel.key} className="h-40 w-full" />
              ))}
            </div>
          ))}
          <Skeleton className="h-16 w-full" />
        </div>
      </section>
    )
  }

  if (isRecording && !hasAnySeries) {
    // Enregistrement sans bloc reçu (ou fenêtré hors donnée) : état vide
    // honnête — le signal s'affichera dès les premiers blocs ingérés.
    return (
      <section data-testid="signals-tab" className="space-y-6">
        <EmptyState
          data-testid="signals-waiting-first-data"
          title={t('signals.states.waitingFirstDataTitle')}
          message={t('signals.states.waitingFirstDataMessage')}
        />
      </section>
    )
  }

  if (panels.length === 0) {
    return (
      <section data-testid="signals-tab" className="space-y-6">
        <EmptyState
          data-testid="signals-empty-no-data"
          title={t('signals.states.noDataTitle')}
          message={t('signals.states.noDataMessage')}
        />
      </section>
    )
  }

  return (
    <section data-testid="signals-tab" className="space-y-6">
      {/* Sélecteur des couches / canaux (couleurs palette F03, pastilles). */}
      <div
        data-testid="signals-channels"
        role="group"
        aria-label={t('signals.layers.ariaLabel')}
        className="flex flex-col gap-3 rounded-lg border border-border bg-card p-4"
      >
        <div className="flex items-center gap-2">
          <Button variant="ghost" size="sm" onClick={() => setHiddenKeys(EMPTY_SET)}>
            {t('signals.layers.all')}
          </Button>
          <Button variant="ghost" size="sm" onClick={() => setHiddenKeys(allKeys)}>
            {t('signals.layers.none')}
          </Button>
        </div>

        {panels.map((panel) => {
          const keys = panel.channels.map((channel) => channel.key)
          const allVisible = keys.length > 0 && keys.every((key) => !hiddenKeys.has(key))
          return (
            <fieldset key={panel.dataType} className="space-y-2">
              <legend className="flex w-full items-center gap-2 text-sm font-medium">
                <Checkbox
                  checked={allVisible}
                  onCheckedChange={() => togglePanel(panel)}
                  aria-label={panel.label}
                />
                {panel.label}
              </legend>
              <div className="flex flex-col gap-1.5 pl-7">
                {panel.channels.map((channel) => (
                  <label
                    key={channel.key}
                    className="flex cursor-pointer items-center gap-2 text-sm"
                  >
                    <Checkbox
                      checked={!hiddenKeys.has(channel.key)}
                      onCheckedChange={() => toggleKey(channel.key)}
                    />
                    <span
                      aria-hidden
                      className="h-2.5 w-2.5 shrink-0 rounded-full"
                      style={{ backgroundColor: colorFor(channel) }}
                    />
                    {channel.label}
                  </label>
                ))}
              </div>
            </fieldset>
          )
        })}

        <div className="flex flex-col gap-1.5 border-t border-border pt-3">
          <label className="flex cursor-pointer items-center gap-2 text-sm">
            <Checkbox
              checked={overlay}
              onCheckedChange={(checked) => setOverlay(checked === true)}
            />
            {t('signals.layers.overlay')}
          </label>
          <label
            className={cn(
              'flex items-center gap-2 text-sm',
              // Inactif (sans superposition) : teinte secondaire tokenisée, pas
              // d'opacité — `opacity-50` sur le texte 14 px passe sous le seuil
              // AA en thème clair (axe color-contrast).
              overlay ? 'cursor-pointer' : 'text-muted-foreground',
            )}
          >
            <Checkbox
              checked={overlay && normalize}
              disabled={!overlay}
              onCheckedChange={(checked) => setNormalize(checked === true)}
            />
            {t('signals.layers.normalize')}
          </label>
          {overlay && normalize ? (
            <p className="pl-7 text-xs text-muted-foreground">
              {t('signals.layers.normalizeWarning')}
            </p>
          ) : null}
        </div>
      </div>

      {/* Barre d'info : suivi live, résolution, plage affichée, export PNG. */}
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-sm text-muted-foreground">
        {isRecording ? (
          // Badge honnête (mirror du bandeau) : « en direct » uniquement si le
          // WebSocket est connecté ; sinon repli par interrogation périodique.
          <span
            data-testid="signals-live-badge"
            role="status"
            className={cn(
              'inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs',
              liveConnected
                ? 'border-success/30 bg-success/10 text-success'
                : 'border-warning/30 bg-warning/10 text-warning',
            )}
          >
            <span
              aria-hidden
              className={cn('size-1.5 rounded-full', liveConnected ? 'bg-success' : 'bg-warning')}
            />
            {liveConnected ? t('realtime.banner.streaming') : t('realtime.banner.fallback')}
          </span>
        ) : null}
        {resolutionN !== null ? (
          <span data-testid="signals-resolution">
            {t('signals.resolution.indicator', { count: resolutionN })}
          </span>
        ) : null}
        <span data-testid="signals-range" className="tabular-nums">
          {formatMSS(displayWindow.startS)}–{formatMSS(displayWindow.endS)} ·{' '}
          {t('signals.range.duration', {
            duration: formatMSS(displayWindow.endS - displayWindow.startS),
          })}
        </span>
        <Button
          data-testid="signals-export"
          variant="secondary"
          size="sm"
          onClick={handleExport}
          disabled={visibleChannels.length === 0}
        >
          <Download />
          {t('signals.export.button')}
        </Button>
      </div>

      {/* Traçabilité multi-appareils (seulement si plus d'un appareil). */}
      {session.devices.length > 1 ? (
        <p data-testid="signals-devices" className="text-xs text-muted-foreground">
          {t('signals.devices.title')} —{' '}
          {session.devices
            .map((device) =>
              t('signals.devices.offset', {
                name: device.device.name,
                offset: device.clock_offset_ms ?? 0,
              }),
            )
            .join(' · ')}
        </p>
      ) : null}

      {/* Liste des annotations (libellé localisé + temps) — l'infobulle du plot
          ne montre que les valeurs par canal. */}
      {annotations.length > 0 ? (
        <ul
          data-testid="signals-annotations"
          className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground"
        >
          {annotations.map((annotation, index) => (
            <li key={`${annotation.kind}-${annotation.offsetS}-${index}`}>
              {t(`signals.annotations.${annotation.kind}`, { defaultValue: annotation.kind })} ·{' '}
              {formatMSS(annotation.offsetS)}
            </li>
          ))}
        </ul>
      ) : null}

      {/* Panneaux (un par type de donnée) ou plot unique superposé. */}
      {overlay ? (
        visibleChannels.length > 0 ? (
          <div className="space-y-2">
            <SignalPlot
              plotId={OVERLAY_PLOT_ID}
              overlay={overlayChannels}
              window={displayWindow}
              fullRange={fullRange}
              units={overlayUnits}
              phases={overlayPhases.length > 0 ? overlayPhases : undefined}
              reps={reps.length > 0 ? reps : undefined}
              annotations={annotations.length > 0 ? annotations : undefined}
              loading={signalsQuery.isFetching}
              heightPx={plotHeight}
              cursorGroupId="signals"
              ariaLabel={t('signals.plot.ariaLabel', { label: t('sessions.detail.tabs.signals') })}
              onWindowChange={handleWindowChange}
              onReset={handleReset}
              onResize={handleResize}
            />
            <PlotResizer heightPx={plotHeight} onHeightChange={setPlotHeight} />
            {/* Légende : libellé + couleur par série visible. */}
            <ul className="flex flex-wrap gap-x-4 gap-y-1 text-xs">
              {visibleChannels.map(({ channel }) => (
                <li key={channel.key} className="flex items-center gap-1.5">
                  <span
                    aria-hidden
                    className="h-2 w-2 rounded-full"
                    style={{ backgroundColor: colorFor(channel) }}
                  />
                  {channel.label}
                </li>
              ))}
            </ul>
          </div>
        ) : null
      ) : (
        panels.map((panel) => (
          <section key={panel.dataType} className="space-y-3">
            {/* h2 (pas h3) : premier niveau de section sous le h1 de la séance —
                l'ordre des titres ne doit augmenter que d'un cran (axe). */}
            <h2 className="text-subheading font-semibold tracking-tight">
              {panel.label}
              {panel.units ? ` (${panel.units})` : null}
            </h2>
            {panel.channels.map((channel) => {
              if (hiddenKeys.has(channel.key)) return null
              const entry = visibleChannels.find((v) => v.channel.key === channel.key)
              const series = entry?.series ?? null
              const channelPhases =
                channel.channelNumber !== null ? phasesByChannel[channel.channelNumber] : undefined
              return (
                <div key={channel.key} className="space-y-1">
                  {/* h3 : sous-section du h2 de panneau (ordre des titres). */}
                  <h3 className="flex items-center gap-2 text-sm font-medium">
                    <span
                      aria-hidden
                      className="h-2.5 w-2.5 rounded-full"
                      style={{ backgroundColor: colorFor(channel) }}
                    />
                    {channel.label}
                  </h3>
                  {!series || series.times.length === 0 ? (
                    // Canal déclaré absent de la réponse (ou fenêtre vide) : état
                    // partiel par canal, jamais d'erreur globale.
                    <p
                      data-testid="signals-channel-unavailable"
                      className="pl-[18px] text-sm text-muted-foreground"
                    >
                      {t('signals.states.channelUnavailable')}
                    </p>
                  ) : (
                    <>
                      <SignalPlot
                        plotId={plotIdFor(channel)}
                        label={channel.label}
                        color={colorFor(channel)}
                        series={series}
                        window={displayWindow}
                        fullRange={fullRange}
                        units={panel.units || undefined}
                        phases={
                          channelPhases && channelPhases.length > 0 ? channelPhases : undefined
                        }
                        reps={reps.length > 0 ? reps : undefined}
                        annotations={annotations.length > 0 ? annotations : undefined}
                        loading={signalsQuery.isFetching}
                        heightPx={plotHeight}
                        cursorGroupId="signals"
                        ariaLabel={t('signals.plot.ariaLabel', { label: channel.label })}
                        onWindowChange={handleWindowChange}
                        onReset={handleReset}
                        onResize={handleResize}
                      />
                      <PlotResizer heightPx={plotHeight} onHeightChange={setPlotHeight} />
                    </>
                  )}
                </div>
              )
            })}
          </section>
        ))
      )}

      {/* Minimap : aperçu global basse résolution (toute la séance). */}
      {minimapChannels.length > 0 ? (
        <Minimap
          channels={minimapChannels}
          fullRange={fullRange}
          window={displayWindow}
          onWindowChange={handleWindowChange}
          ariaLabel={t('signals.minimap.ariaLabel')}
        />
      ) : null}

      {/* Résumé accessible (ancrage des assertions E2E). */}
      <p data-testid="signals-summary" className="sr-only">
        {t('signals.summary.label')} : {summaryParts.join(' ')}
      </p>
    </section>
  )
}
