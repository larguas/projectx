/**
 * F11 — Modèles d'affichage de l'analyse d'une séance.
 *
 * ⚠️ PROVISOIRE : les endpoints de la feature 09 du backend
 * (`GET /sessions/{id}/analytics/`, `GET /sessions/{id}/analytics/runs/`,
 * `POST …/runs/`) ne sont pas encore dans le contrat OpenAPI, donc absents du
 * client généré. La règle « client généré uniquement » interdit de les appeler
 * (fetch manuel et types d'API écrits à la main exclus) ; on n'invente aucune
 * donnée en attendant (voir `docs/MOCKS.md`). Ces modèles d'affichage calquent
 * le contrat attendu (`backend/docs/09-analytics.md`) : ils seront remplacés par
 * les types du schéma généré + un mapping dès que la feature 09 sera prête.
 */

/** Statuts d'un run d'analyse (valeurs backend — feature 09). */
export type RunStatus = 'pending' | 'running' | 'succeeded' | 'failed'

/** Indicateurs indirects par canal (codes stables du backend). */
export type MetricId =
  | 'rms'
  | 'mav'
  | 'iemg'
  | 'peak'
  | 'mean_frequency'
  | 'median_frequency'
  | 'zero_crossing'
  | 'waveform_length'

/** Indicateurs de niveau séance (globaux au run). */
export type SessionMetricId = 'active_duration' | 'activation_ratio' | 'repetition_count'

/**
 * Codes de réserves renvoyés par le backend (décision d'architecture n°6 :
 * l'interface les affiche, ne les recalcule jamais). Un code inconnu est
 * affiché tel quel — jamais masqué.
 */
export type CaveatCode =
  'setup_not_declared' | 'no_applicable_calibration' | 'low_signal_quality' | (string & {})

/** Run d'analyse (`analytics.AnalysisRun` de la feature 09). */
export interface AnalyticsRun {
  id: string
  status: RunStatus
  /** Version de l'algorithme (traçabilité). */
  algorithmVersion: string
  /** `auto` = déclenché par la fin de séance ; `user` = retraitement manuel. */
  triggeredBy: 'auto' | 'user'
  createdAt: string
  startedAt: string | null
  finishedAt: string | null
  /** Erreur lisible fournie par le backend (affichée telle quelle). */
  error: string | null
  /** Run épinglé : son résultat ne change pas sans action explicite. */
  isPinned: boolean
}

/** Résultats d'un canal pour un run donné. */
export interface ChannelAnalysis {
  /** Nom du muscle + côté, affichés tels quels (pas l'identifiant technique). */
  muscleLabel: string
  side: 'left' | 'right' | null
  /** Valeurs brutes par indicateur (`null` = non calculée). */
  metrics: Partial<Record<MetricId, number | null>>
  /**
   * Valeurs normalisées en % MVC — fournies par le backend UNIQUEMENT si une
   * calibration applicable existe (sinon absent/`null`, jamais recalculées ici).
   */
  mvcPercent: Partial<Record<MetricId, number | null>>
  /** Durée d'activation du canal, en secondes. */
  activeDurationS: number
  /** Part de la séance pendant laquelle le canal était actif (0–1). */
  activationRatio: number
  /** Répétitions détectées (`null` = non détectées). */
  repetitionCount: number | null
}

/** Alerte du rapport de qualité, en langage clair (fournie par le backend). */
export interface QualityAlert {
  severity: 'info' | 'warning'
  message: string
}

/** Plage problématique du signal, en langage clair. */
export interface QualityRange {
  startS: number
  endS: number
  reason: string
}

/** Rapport de qualité du signal (feature 09). */
export interface SignalQuality {
  /** Score 0–100 (plus c'est haut, meilleur est le signal). */
  score: number
  alerts: QualityAlert[]
  ranges: QualityRange[]
}

/** Traçabilité d'un run — tout vient du backend (décision n°6). */
export interface ProvenanceInfo {
  algorithmVersion: string
  /** Paramètres de filtrage appliqués (ex. « Passe-bande : 20–450 Hz »). */
  filters: Array<{ label: string; value: string }>
  sampleRateHz: number | null
  deviceModel: string | null
  /** Calibration applicable au run (`null` = aucune → pas de % MVC). */
  calibration: { type: 'mvc' | 'rest_baseline'; date: string } | null
  setupName: string | null
  protocolVersion: string | null
  processedAt: string | null
}

/** Charge complète de l'onglet « Analyse » pour une séance. */
export interface AnalyticsData {
  /** Run sélectionné (par défaut : dernier réussi, ou épinglé). */
  run: AnalyticsRun
  /** Historique des runs, du plus récent au plus ancien. */
  runs: AnalyticsRun[]
  channels: ChannelAnalysis[]
  quality: SignalQuality | null
  provenance: ProvenanceInfo | null
  caveats: CaveatCode[]
}

/** Paramètres de retraitement (valeurs par défaut fournies par le backend). */
export interface ReprocessParams {
  /** Fenêtre glissante de la référence MVC, en ms (défaut serveur : 500). */
  mvc_window_ms: number
}

/** Valeurs par défaut du formulaire de retraitement (feature 09 du backend). */
export const DEFAULT_REPROCESS_PARAMS: ReprocessParams = { mvc_window_ms: 500 }
