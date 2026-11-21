/**
 * F11 — Modèles d'affichage de l'analyse d'une séance.
 *
 * Le contrat OpenAPI (feature 09) expose désormais `GET /sessions/{id}/analytics/`,
 * `GET …/runs/` et `POST …/runs/` : les types générés sont ré-exportés ci-dessous
 * et le mapping vers les modèles d'affichage vit dans `mapping.ts`
 * (`toAnalysisView`). Ce fichier ne contient que les modèles consommés par les
 * composants de l'onglet — aucune donnée n'est inventée ni recalculée ici.
 *
 * `GET /analytics/` renvoie `SessionAnalytics` (le run courant + ses caveats à la
 * racine) ; la liste des runs et le détail de run restent `AnalysisRun` (sans
 * caveats) — le champ n'est pas ajouté là où il n'existe pas.
 */

import type { components } from '@/api/schema'

/** Run d'analyse (contrat feature 09) — résultats embarqués dans `results`. */
export type AnalysisRun = components['schemas']['AnalysisRun']

/**
 * Réponse de `GET /sessions/{id}/analytics/` : le run courant + ses caveats à la
 * racine (`caveats` required/readOnly dans le schéma généré).
 */
export type SessionAnalytics = components['schemas']['SessionAnalytics']

/** Indicateur produit par un run. */
export type AnalyticsResult = components['schemas']['AnalyticsResult']

/** Corps de `POST /sessions/{id}/analytics/runs/` (retraitement à la demande). */
export type RunCreateRequest = components['schemas']['RunCreateRequest']

/** Statuts d'un run d'analyse (valeurs backend). */
export type RunStatus = 'pending' | 'running' | 'succeeded' | 'failed'

/** Indicateurs indirects par canal (identifiants stables d'affichage ; i18n `analytics.metrics.<id>`). */
export type MetricId =
  | 'rms'
  | 'mav'
  | 'iemg'
  | 'peak'
  | 'mean_frequency'
  | 'median_frequency'
  | 'zero_crossing'
  | 'waveform_length'

/** Indicateurs de niveau canal/séance (durée, activation, répétitions). */
export type SessionMetricId = 'active_duration' | 'activation_ratio' | 'repetition_count'

/** Tous les identifiants d'indicateurs affichables. */
export type AllMetricId = MetricId | SessionMetricId

/**
 * Codes de réserves renvoyés par le backend (décision d'architecture n°6 :
 * l'interface les affiche, ne les recalcule jamais). Un code inconnu est
 * affiché tel quel — jamais masqué (`analytics.caveats.unknown`).
 */
export type CaveatCode = string

/** Valeur d'un indicateur, prête à l'affichage. */
export interface MetricValue {
  id: AllMetricId
  /** Valeur backend ; `null` = non calculable (affichée « — »). */
  value: number | null
  /** Unité affichée (catalogue `metrics.ts`) ; `%` si normalisée en MVC. */
  unit: string
  /** Décimales maximales à l'affichage (catalogue `metrics.ts`). */
  precision: number
  /** `true` si le backend a exprimé la valeur en % MVC (amplitude + calibration applicable). */
  normalized: boolean
}

/** Indicateurs d'un canal capteur (`channelId = null` → IMU / niveau séance). */
export interface ChannelMetrics {
  channelId: number | null
  /** Libellé d'affichage localisé (muscle + côté, ou IMU). */
  label: string
  metrics: MetricValue[]
}

/** Alerte du rapport de qualité (message backend affiché tel quel ; plages converties en secondes). */
export interface QualityAlert {
  code: string
  severity: 'warning' | 'error'
  message: string
  /** Plage en secondes (`null` = absente ou fréquence d'échantillonnage inconnue) ; fin exclusive. */
  startS: number | null
  endS: number | null
}

/** Rapport de qualité par flux (un par canal EMG + un global IMU). */
export interface QualityStream {
  /** Clé stable : `emg:<channelId>` ou `imu`. */
  key: string
  label: string
  /** Score 0–100 (plus c'est haut, meilleur est le signal). */
  score: number
  ok: boolean
  alerts: QualityAlert[]
  durationS: number | null
}

/** Traçabilité d'un run — tout vient du backend (décision n°6). */
export interface Provenance {
  algorithmVersion: string
  /** `finished_at`, sinon `started_at`. */
  processedAt: string | null
  triggeredBy: 'auto' | 'user' | null
  isPinned: boolean
  sampleRates: Array<{ dataType: string; rate: number }>
  deviceModels: string[]
  protocolVersion: number | null
  /** Canaux disposant d'une référence MVC applicable. */
  calibratedChannels: number[]
  /** Placement déclaré de la séance (nom du setup) ; `null` = non renseigné. */
  setupName: string | null
  manualReps: number | null
  /** Paramètres du moteur tels que fournis (passe-bande, fenêtres…). */
  params: Record<string, unknown> | null
}

/** Charge complète de l'onglet « Analyse » pour un run donné. */
export interface AnalysisView {
  runId: string
  status: RunStatus
  error: string | null
  createdAt: string
  /** Réserves racine de la réponse (localisées par l'appelant via `analytics.caveats.*`). */
  caveats: CaveatCode[]
  channels: ChannelMetrics[]
  /** Indicateurs de niveau séance (repetition_count). */
  sessionLevel: MetricValue[]
  quality: QualityStream[]
  provenance: Provenance
}

/** Libellés fournis au mapping (construits par l'onglet depuis la séance + i18n). */
export interface AnalysisLabels {
  /** Canaux EMG de la séance, dans l'ordre d'affichage. */
  channels: Array<{ channelId: number; label: string }>
  imuLabel: string
  /** Nom du setup déclaré ; `null` si placement absent ou non déclaré (traçabilité). */
  setupName: string | null
}

/** Valeurs du formulaire de retraitement. */
export interface ReprocessFormValues {
  /** Fenêtre glissante de la référence MVC, en ms (100–2000 ; défaut serveur : 500). */
  mvcWindowMs: number
}

/** Défaut du formulaire de retraitement (défaut serveur : 500 ms). */
export const DEFAULT_MVC_WINDOW_MS = 500
