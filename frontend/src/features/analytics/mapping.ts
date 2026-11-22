/**
 * F11 — Mapping de la réponse backend (`SessionAnalytics`, feature 09 : run courant
 * + caveats à la racine) vers le modèle d'affichage `AnalysisView` consommé par les
 * composants de l'onglet.
 *
 * Règles (contrat F11) :
 * - ids de métriques backend → affichage (`mean_freq` → `mean_frequency`…) ; un id
 *   inconnu est ignoré silencieusement, jamais source de crash ;
 * - ordre des canaux = `labels.channels`, les canaux non déclarés (présents dans
 *   `results`) sont ajoutés à la fin avec un libellé défensif (`String(channelId)`) ;
 * - `% MVC` : le frontend ne recalcule jamais — l'unité passe à `%` et
 *   `normalized: true` uniquement pour rms/mav/iemg/peak quand
 *   `input_summary.calibration` a une entrée pour le canal (clé = numéro de canal) ;
 * - plages d'alertes qualité : indices d'échantillons (fin exclusive) convertis en
 *   secondes via `sample_rates[data_type]` (`null` si la fréquence est inconnue).
 */

import type { operations } from '@/api/schema'

import { ALL_METRICS, CHANNEL_METRICS } from './metrics'
import type {
  AnalysisLabels,
  AnalysisRun,
  AnalysisView,
  AnalyticsResult,
  AllMetricId,
  ChannelMetrics,
  MetricId,
  MetricValue,
  Provenance,
  QualityAlert,
  QualityStream,
  SessionAnalytics,
} from './types'

/** Id backend de l'indicateur demandé par `GET /athletes/{id}/summary/?metric=`. */
type SummaryMetricParam = NonNullable<
  operations['athletes_summary']['parameters']['query']
>['metric']

/**
 * Ids de métriques backend → identifiants stables d'affichage (les autres sont
 * ignorés). Exporté pour le tableau de bord (F13) : la tendance lit les valeurs
 * de run via ce même mapping — jamais de table dupliquée.
 */
export const METRIC_ID_BY_BACKEND: Record<string, AllMetricId> = {
  rms: 'rms',
  mav: 'mav',
  iemg: 'iemg',
  peak: 'peak',
  mean_freq: 'mean_frequency',
  median_freq: 'median_frequency',
  zero_crossing_rate: 'zero_crossing',
  waveform_length: 'waveform_length',
}

/**
 * Inverse de `METRIC_ID_BY_BACKEND` (id d'affichage → id backend) : le tableau
 * de bord (F13) demande la tendance de l'indicateur choisi via cet identifiant.
 * Dérivé de la même table — jamais dupliqué (le cast est sûr : les 8 entrées
 * couvrent exactement les ids d'affichage des canaux, injectifs par id backend).
 */
export const BACKEND_METRIC_ID_BY_ID: Record<MetricId, SummaryMetricParam> = Object.fromEntries(
  Object.entries(METRIC_ID_BY_BACKEND).map(([backendId, displayId]) => [displayId, backendId]),
) as Record<MetricId, SummaryMetricParam>

/** Features d'amplitude normalisées EN PLACE par le moteur quand la calibration s'applique. */
const NORMALIZABLE_METRICS: ReadonlySet<AllMetricId> = new Set(['rms', 'mav', 'iemg', 'peak'])

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function asNumber(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null
}

function asStringArray(value: unknown): string[] {
  return Array.isArray(value)
    ? value.filter((entry): entry is string => typeof entry === 'string')
    : []
}

/** Résumé des entrées (`input_summary`, JSON non typé dans le schéma) — lecture défensive. */
interface ParsedInputSummary {
  sampleRates: Record<string, number>
  deviceModels: string[]
  protocolVersion: number | null
  calibration: Record<string, unknown>
  manualReps: number | null
}

function parseInputSummary(raw: unknown): ParsedInputSummary {
  if (!isRecord(raw)) {
    return {
      sampleRates: {},
      deviceModels: [],
      protocolVersion: null,
      calibration: {},
      manualReps: null,
    }
  }
  const sampleRatesRaw = isRecord(raw.sample_rates) ? raw.sample_rates : {}
  const sampleRates: Record<string, number> = {}
  for (const [dataType, rate] of Object.entries(sampleRatesRaw)) {
    const numericRate = asNumber(rate)
    if (numericRate !== null) sampleRates[dataType] = numericRate
  }
  return {
    sampleRates,
    deviceModels: asStringArray(raw.device_models),
    protocolVersion: asNumber(raw.protocol_version),
    calibration: isRecord(raw.calibration) ? raw.calibration : {},
    manualReps: asNumber(raw.manual_reps),
  }
}

/** Clés numériques du dictionnaire de calibration (numéros de canal). */
function calibratedChannelIds(calibration: Record<string, unknown>): number[] {
  return Object.keys(calibration)
    .filter((key) => /^\d+$/.test(key))
    .map(Number)
}

/** Unité/precision d'un indicateur depuis le catalogue (`metrics.ts`). */
function metricMeta(id: AllMetricId): { unit: string; precision: number } {
  return ALL_METRICS.find((meta) => meta.id === id) ?? { unit: '', precision: 0 }
}

function metricValue(id: AllMetricId, value: number | null, normalized: boolean): MetricValue {
  const meta = metricMeta(id)
  return { id, value, unit: normalized ? '%' : meta.unit, precision: meta.precision, normalized }
}

/** Libellé d'un canal (défensif : `String(channelId)` si non déclaré dans la séance). */
function channelLabel(labels: AnalysisLabels, channelId: number): string {
  return labels.channels.find((entry) => entry.channelId === channelId)?.label ?? String(channelId)
}

/** Les 8 features de fenêtre (`scope=window`) d'un canal, dans l'ordre du catalogue. */
function windowMetricsFor(
  results: AnalyticsResult[],
  channelId: number,
  calibrated: boolean,
): MetricValue[] {
  const valueById = new Map<AllMetricId, number | null>()
  for (const result of results) {
    if (result.scope !== 'window' || result.channel_id !== channelId) continue
    const id = METRIC_ID_BY_BACKEND[result.metric]
    if (id === undefined) continue // Id inconnu : ignoré silencieusement.
    valueById.set(id, asNumber(result.value))
  }
  return CHANNEL_METRICS.filter((meta) => valueById.has(meta.id)).map((meta) =>
    metricValue(
      meta.id,
      valueById.get(meta.id) ?? null,
      calibrated && NORMALIZABLE_METRICS.has(meta.id),
    ),
  )
}

/** Durée active (Σ phases) + rapport d'activation d'un canal (lignes `activation`). */
function activationMetricsFor(results: AnalyticsResult[], channelId: number): MetricValue[] {
  const values: MetricValue[] = []
  for (const result of results) {
    if (
      result.metric !== 'activation' ||
      result.scope !== 'session' ||
      result.channel_id !== channelId
    )
      continue
    const detail = isRecord(result.result) ? result.result : {}
    const phases = Array.isArray(detail.phases) ? detail.phases : []
    let activeS = 0
    for (const phase of phases) {
      if (!Array.isArray(phase)) continue
      const start = asNumber(phase[0])
      const end = asNumber(phase[1])
      if (start !== null && end !== null && end > start) activeS += end - start
    }
    values.push(metricValue('active_duration', activeS, false))
    const ratio = asNumber(detail.activation_ratio)
    if (ratio !== null) values.push(metricValue('activation_ratio', ratio, false))
  }
  return values
}

/** Indicateurs de niveau séance : uniquement `repetition_count` (`channel_id=null`). */
function sessionLevelFor(results: AnalyticsResult[]): MetricValue[] {
  const values: MetricValue[] = []
  for (const result of results) {
    if (result.metric !== 'repetition_count' || result.scope !== 'session') continue
    if (result.channel_id !== null && result.channel_id !== undefined) continue
    values.push(metricValue('repetition_count', asNumber(result.value), false))
  }
  return values
}

/** Alertes d'un rapport de qualité : sévérité `warning`/`error` seulement, plages en secondes. */
function parseQualityAlerts(raw: unknown, rate: number | null): QualityAlert[] {
  if (!Array.isArray(raw)) return []
  const alerts: QualityAlert[] = []
  for (const entry of raw) {
    if (!isRecord(entry)) continue
    const severity =
      entry.severity === 'warning' || entry.severity === 'error' ? entry.severity : null
    if (severity === null) continue // Sévérité hors contrat : non affichée.
    const startIdx = asNumber(entry.start_idx)
    const endIdx = asNumber(entry.end_idx)
    alerts.push({
      code: typeof entry.code === 'string' ? entry.code : '',
      severity,
      message: typeof entry.message === 'string' ? entry.message : '',
      startS: rate !== null && startIdx !== null ? startIdx / rate : null,
      endS: rate !== null && endIdx !== null ? endIdx / rate : null,
    })
  }
  return alerts
}

/** Un `QualityStream` par résultat `quality_score` (clé `emg:<id>` ou `imu`). */
function qualityStreamsFor(
  results: AnalyticsResult[],
  labels: AnalysisLabels,
  sampleRates: Record<string, number>,
): QualityStream[] {
  const streams: QualityStream[] = []
  for (const result of results) {
    if (result.metric !== 'quality_score') continue
    const detail = isRecord(result.result) ? result.result : {}
    const dataType = typeof detail.data_type === 'string' ? detail.data_type : null
    const rate = dataType !== null ? (sampleRates[dataType] ?? null) : null
    const channelId = result.channel_id
    streams.push({
      key: channelId !== null && channelId !== undefined ? `emg:${channelId}` : 'imu',
      label:
        channelId !== null && channelId !== undefined
          ? channelLabel(labels, channelId)
          : labels.imuLabel,
      score: asNumber(detail.score) ?? 0,
      ok: detail.ok === true,
      alerts: parseQualityAlerts(detail.alerts, rate),
      durationS: asNumber(detail.duration_s),
    })
  }
  return streams
}

function provenanceFor(
  run: AnalysisRun,
  summary: ParsedInputSummary,
  labels: AnalysisLabels,
): Provenance {
  const params = isRecord(run.params) ? run.params : null
  return {
    algorithmVersion: run.algorithm_version,
    processedAt: run.finished_at ?? run.started_at ?? null,
    triggeredBy: run.triggered_by ?? null,
    isPinned: run.is_pinned === true,
    sampleRates: Object.entries(summary.sampleRates).map(([dataType, rate]) => ({
      dataType,
      rate,
    })),
    deviceModels: summary.deviceModels,
    protocolVersion: summary.protocolVersion,
    calibratedChannels: calibratedChannelIds(summary.calibration),
    // Le placement est un contexte de SÉANCE (pas du run) : transmis via les
    // libellés construits par l'onglet depuis le détail de séance.
    setupName: labels.setupName,
    manualReps: summary.manualReps,
    params,
  }
}

/** Convertit la réponse `SessionAnalytics` (run courant + caveats) en charge complète de l'onglet. */
export function toAnalysisView(run: SessionAnalytics, labels: AnalysisLabels): AnalysisView {
  const summary = parseInputSummary(run.input_summary)
  const calibrated = new Set(calibratedChannelIds(summary.calibration))
  const results = run.results ?? []

  // Ordre des canaux : `labels.channels` d'abord ; un canal présent dans `results`
  // mais absent de la séance est ajouté à la fin avec un libellé défensif.
  const channelOrder: Array<{ channelId: number; label: string }> = [...labels.channels]
  const known = new Set(labels.channels.map((entry) => entry.channelId))
  for (const result of results) {
    const channelId = result.channel_id
    if (channelId === null || channelId === undefined || known.has(channelId)) continue
    known.add(channelId)
    channelOrder.push({ channelId, label: String(channelId) })
  }

  const channels: ChannelMetrics[] = channelOrder.map(({ channelId, label }) => ({
    channelId,
    label,
    metrics: [
      ...windowMetricsFor(results, channelId, calibrated.has(channelId)),
      ...activationMetricsFor(results, channelId),
    ],
  }))

  return {
    runId: run.id,
    // `status` est optionnel dans le schéma (jamais absent en pratique) : sans lui,
    // on considère le run réussi pour afficher les résultats embarqués.
    status: run.status ?? 'succeeded',
    error: run.error ?? null,
    createdAt: run.created_at,
    // Déclaré required dans le schéma (`SessionAnalytics`) : lu tel quel. La copie
    // passe de l'array en lecture seule du client généré à l'array du modèle d'affichage.
    caveats: [...run.caveats],
    channels,
    sessionLevel: sessionLevelFor(results),
    quality: qualityStreamsFor(results, labels, summary.sampleRates),
    provenance: provenanceFor(run, summary, labels),
  }
}
