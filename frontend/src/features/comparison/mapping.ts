/**
 * F14 — Mapping des réponses backend vers le modèle d'affichage de comparaison.
 *
 * Règles (contrat F14) :
 * - la comparabilité, les caveats et l'état de calibration viennent UNIQUEMENT du
 *   backend : ce module affine (`setup_comparison` est un dictionnaire libre dans
 *   le schéma généré) et localise, il ne recalcule rien ;
 * - `canShowDifference` est LA règle d'affichage centralisée : une différence
 *   chiffrée n'est présentée que si le niveau du backend le permet
 *   (`identical` / `equivalent` / `approximate`) ;
 * - les métriques côte à côte sont extraites des runs courants (feature 09) via
 *   le tableau de mapping partagé `METRIC_ID_BY_BACKEND` — jamais dupliqué.
 */

import type { TFunction } from 'i18next'

import type { ComparabilityLevel } from '@/components/ComparabilityBadge'
import type { components } from '@/api/schema'
import { BACKEND_METRIC_ID_BY_ID, METRIC_ID_BY_BACKEND } from '@/features/analytics/mapping'
import { CHANNEL_METRICS } from '@/features/analytics/metrics'
import type { AnalyticsResult, MetricId, SessionAnalytics } from '@/features/analytics/types'

import type { BalanceQuery, ProgressQuery } from './comparisonApi'

type Comparability = components['schemas']['Comparability']
type AthleteProgressPoint = components['schemas']['AthleteProgressPoint']

/** Niveaux connus du backend (doc 09) — toute autre valeur est traitée comme `unknown`. */
const KNOWN_LEVELS: ReadonlySet<string> = new Set<ComparabilityLevel>([
  'identical',
  'equivalent',
  'approximate',
  'different',
  'unknown',
])

/** Comparabilité affinée, prête à afficher (niveau sûr + raisons + caveats stables). */
export interface ComparabilityView {
  /** Niveau du backend (`setup_comparison.level`) ; inconnu → `unknown`. */
  level: ComparabilityLevel
  /** Raisons lues du backend (`setup_comparison.reasons`), texte final. */
  reasons: string[]
  /** Codes stables de caveats du backend, tels que renvoyés. */
  caveats: string[]
  /** Les deux séances ont été enregistrées avec le même modèle d'appareil. */
  deviceModelMatch: boolean
  /** Nombre de calibrations applicables par séance (0 = aucune). */
  calibrationCountA: number
  calibrationCountB: number
}

function asStringArray(value: unknown): string[] {
  return Array.isArray(value)
    ? value.filter((entry): entry is string => typeof entry === 'string')
    : []
}

/**
 * Affine la réponse `Comparability` (schéma libre) en vue d'affichage. Lecture
 * défensive : un champ manquant ou hors contrat ne doit jamais faire planter
 * l'écran — le niveau retombe sur `unknown`, qui interdit toute différence.
 */
export function toComparabilityView(raw: Comparability): ComparabilityView {
  const setupComparison =
    raw.setup_comparison !== null && typeof raw.setup_comparison === 'object'
      ? (raw.setup_comparison as Record<string, unknown>)
      : {}
  const levelRaw = setupComparison.level
  const level: ComparabilityLevel =
    typeof levelRaw === 'string' && KNOWN_LEVELS.has(levelRaw)
      ? (levelRaw as ComparabilityLevel)
      : 'unknown'

  return {
    level,
    reasons: asStringArray(setupComparison.reasons),
    caveats: asStringArray(raw.caveats),
    deviceModelMatch: raw.device_model_match === true,
    calibrationCountA: Array.isArray(raw.calibrations?.a) ? raw.calibrations.a.length : 0,
    calibrationCountB: Array.isArray(raw.calibrations?.b) ? raw.calibrations.b.length : 0,
  }
}

/**
 * Règle d'affichage centralisée (F14) : une différence CHIFFRÉE n'est présentée
 * que si le niveau de comparabilité du backend le permet. `different` et
 * `unknown` → aucune valeur d'écart, seulement l'explication et les réserves.
 */
export function canShowDifference(level: ComparabilityLevel): boolean {
  return level === 'identical' || level === 'equivalent' || level === 'approximate'
}

/**
 * Localise des codes stables de caveats (comparabilité, progression, équilibre).
 * Un code sans traduction tombe sur le libellé générique avec le code en clair —
 * jamais de silence.
 */
export function caveatItems(codes: readonly string[], t: TFunction): string[] {
  return codes.map((code) =>
    t(`comparison.caveats.${code}`, { defaultValue: t('comparison.caveats.unknown', { code }) }),
  )
}

/** Valeurs de fenêtre (`scope=window`) d'un canal, par id d'affichage. */
export interface ChannelWindowValues {
  channelId: number
  values: Partial<Record<MetricId, number>>
}

function asNumber(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null
}

/** Ids d'affichage des indicateurs de canal (les seuls attendus par canal). */
const CHANNEL_METRIC_IDS: ReadonlySet<string> = new Set(CHANNEL_METRICS.map((meta) => meta.id))

function isChannelMetricId(id: string): id is MetricId {
  return CHANNEL_METRIC_IDS.has(id)
}

/**
 * Extrait les indicateurs de fenêtre d'un run courant par canal (moyennes déjà
 * calculées côté serveur). Ids backend → ids d'affichage via le mapping partagé ;
 * un id inconnu ou hors niveau canal est ignoré silencieusement.
 */
export function windowMetricsByChannel(results: readonly AnalyticsResult[]): ChannelWindowValues[] {
  const byChannel = new Map<number, Partial<Record<MetricId, number>>>()
  for (const result of results) {
    if (result.scope !== 'window') continue
    const channelId = result.channel_id
    if (channelId === null || channelId === undefined) continue
    const metricId = METRIC_ID_BY_BACKEND[result.metric]
    if (metricId === undefined || !isChannelMetricId(metricId)) continue
    const value = asNumber(result.value)
    if (value === null) continue
    const entry = byChannel.get(channelId) ?? {}
    entry[metricId] = value
    byChannel.set(channelId, entry)
  }
  return [...byChannel.entries()]
    .map(([channelId, values]) => ({ channelId, values }))
    .sort((a, b) => a.channelId - b.channelId)
}

/** Filtres de la progression, niveau d'affichage (ids stables de l'interface). */
export interface ProgressFilters {
  /** Indicateur affiché (id d'affichage `CHANNEL_METRICS`). */
  metricId: MetricId
  /** UUID d'exercice filtrant ; `null` = tous les exercices. */
  exerciseId: string | null
  /** Borne basse de période (`YYYY-MM-DD`) ; `null` = sans borne. */
  from: string | null
  /** Borne haute de période (`YYYY-MM-DD`) ; `null` = sans borne. */
  to: string | null
}

/** Filtres par défaut : indicateur RMS, tous exercices, période entière. */
export const DEFAULT_PROGRESS_FILTERS: ProgressFilters = {
  metricId: 'rms',
  exerciseId: null,
  from: null,
  to: null,
}

/** Filtres d'affichage → paramètres backend (id d'affichage → id backend partagé). */
export function toProgressQuery(filters: ProgressFilters): ProgressQuery {
  return {
    metric: BACKEND_METRIC_ID_BY_ID[filters.metricId],
    exercise: filters.exerciseId ?? undefined,
    from: filters.from ?? undefined,
    to: filters.to ?? undefined,
  }
}

/** Filtres de l'équilibre G/D, niveau d'affichage. */
export interface BalanceFilters {
  /** Indicateur affiché (id d'affichage `CHANNEL_METRICS`). */
  metricId: MetricId
  /** Code d'un groupe musculaire filtrant ; `null` = tous les groupes. */
  groupCode: string | null
  from: string | null
  to: string | null
}

/** Filtres par défaut : indicateur RMS, tous groupes, période entière. */
export const DEFAULT_BALANCE_FILTERS: BalanceFilters = {
  metricId: 'rms',
  groupCode: null,
  from: null,
  to: null,
}

/** Filtres d'affichage → paramètres backend (id d'affichage → id backend partagé). */
export function toBalanceQuery(filters: BalanceFilters): BalanceQuery {
  return {
    metric: BACKEND_METRIC_ID_BY_ID[filters.metricId],
    group: filters.groupCode ?? undefined,
    from: filters.from ?? undefined,
    to: filters.to ?? undefined,
  }
}

/**
 * Niveaux de comparabilité, dans l'ordre sémantique (du plus au moins fiable) :
 * ordre stable des séries du graphique de progression et de la légende.
 */
export const PROGRESS_LEVELS: readonly ComparabilityLevel[] = [
  'identical',
  'equivalent',
  'approximate',
  'different',
  'unknown',
]

/** Point de progression affiné, prêt à afficher (légende, infobulle). */
export interface ProgressPointView {
  date: string
  value: number
  /** Niveau du backend par rapport à la référence ; valeur inconnue → `unknown`. */
  level: ComparabilityLevel
  exerciseName: string | null
  setupDeclared: boolean
  setupName: string | null
  calibrationApplicable: boolean
}

/**
 * Ligne de données du graphique : un point par date, avec la valeur du niveau
 * correspondant (les autres niveaux restent `undefined` — le trait ne relie que
 * les points d'un même niveau). `point` porte le contexte de l'infobulle.
 */
export type ProgressChartRow = {
  date: string
  point: ProgressPointView
} & Partial<Record<ComparabilityLevel, number>>

/**
 * Points de la courbe de progression (règle d'affichage F14) :
 * - les séances marquées `artifact` par le backend sont EXCLUES de la courbe
 *   (le backend marque, n'exclut pas — l'exclusion est ici, côté affichage) ;
 * - le niveau de comparabilité est lu tel quel du backend (une valeur hors
 *   contrat retombe sur `unknown`, jamais recalculé).
 */
export function progressChartPoints(points: readonly AthleteProgressPoint[]): ProgressChartRow[] {
  const rows: ProgressChartRow[] = []
  for (const point of points) {
    if (point.artifact === true) continue // Exclue de la courbe (règle d'affichage).
    const view = toProgressPointView(point)
    const row: ProgressChartRow = { date: point.date, point: view }
    row[view.level] = point.value
    rows.push(row)
  }
  return rows
}

/** Affine un point de progression (niveau sûr + contexte d'infobulle). */
export function toProgressPointView(point: AthleteProgressPoint): ProgressPointView {
  const levelRaw = point.comparability_level
  return {
    date: point.date,
    value: point.value,
    level: KNOWN_LEVELS.has(levelRaw) ? levelRaw : 'unknown',
    exerciseName: point.exercise_name ?? null,
    setupDeclared: point.setup_declared === true,
    setupName: point.setup_name ?? null,
    calibrationApplicable: point.calibration_applicable === true,
  }
}

/** Ligne d'indicateur côte à côte pour un canal (valeurs brutes des deux runs). */
export interface SideBySideRow {
  channelId: number
  valueA: number | null
  valueB: number | null
}

/**
 * Lignes côte à côte d'un indicateur : union des canaux présents dans les deux
 * runs courants (moyennes de fenêtre, calculées côté serveur — rien n'est
 * recalculé ici). Les libellés muscle/côté sont fournis par l'appelant.
 */
export function sideBySideRows(
  metricId: MetricId,
  runA: SessionAnalytics | undefined,
  runB: SessionAnalytics | undefined,
): SideBySideRow[] {
  const entriesA = windowMetricsByChannel(runA?.results ?? [])
  const entriesB = windowMetricsByChannel(runB?.results ?? [])
  const valueFor = (entries: ChannelWindowValues[], channelId: number): number | null =>
    entries.find((entry) => entry.channelId === channelId)?.values[metricId] ?? null

  const channelIds = new Set<number>([...entriesA, ...entriesB].map((entry) => entry.channelId))
  return [...channelIds]
    .sort((a, b) => a - b)
    .map((channelId) => ({
      channelId,
      valueA: valueFor(entriesA, channelId),
      valueB: valueFor(entriesB, channelId),
    }))
}
