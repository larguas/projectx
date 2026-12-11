/**
 * F13 — Modèles d'affichage du tableau de bord.
 *
 * Les agrégations (compteurs, durées, tendance, séances à examiner) sont
 * calculées côté serveur par `GET /athletes/{id}/summary/` : le frontend ne
 * recalcule rien, il affiche ce que le backend fournit (décision
 * d'architecture n°6). Les réserves (`caveats`) et avertissements restent
 * ceux du backend, affichés tels quels par les composants.
 */

/** Fenêtre glissante de la tendance (valeurs du paramètre `period`). */
export type DashboardPeriod = 'week' | 'month' | 'quarter'

/** Signaux d'onboarding, tous dérivés de l'état réel du serveur. */
export interface OnboardingSignals {
  /** Le propre profil sportif existe (`email` non nul). */
  hasOwnProfile: boolean
  /** Au moins un capteur visible. */
  hasDevice: boolean
  /** Un module PC est autorisé (`client_type = pc_agent`). */
  hasPcClient: boolean
  /** Au moins une séance terminée. */
  hasFirstSession: boolean
}

/** Étapes de la checklist, dans l'ordre du parcours de démarrage. */
export type OnboardingStepId = 'profile' | 'device' | 'pcClient' | 'firstSession'

/** Checklist dérivée de l'état réel — jamais d'un état local arbitraire. */
export interface OnboardingState {
  steps: Array<{ id: OnboardingStepId; done: boolean }>
  allDone: boolean
}

/**
 * Régions du corps (vocabulaire backend : `trunk`, `upper_limb`, `lower_limb`).
 * Le schéma généré produit un simple `string` : l'union conserve le vocabulaire
 * connu pour l'autocomplétion sans rejeter une région inattendue — le mapping
 * copie la valeur du backend telle quelle (jamais de valeur inventée).
 */
export type MuscleGroupRegion = 'trunk' | 'upper_limb' | 'lower_limb' | (string & {})

/** Groupe musculaire avec activité sur 30 jours (bloc `muscles.groups[]`). */
export interface DashboardMuscleGroup {
  code: string // ex. 'thigh', 'glutes', 'upper_arm'
  name: string // libellé fourni par le backend, affiché tel quel
  body_region: MuscleGroupRegion
  /** Moyenne du paramètre (µV), float brut — formater à l'affichage. */
  value: number
  session_count: number
  /** Un point par séance analysée, de l'ancien au récent. */
  trend: Array<{ date: string; value: number }>
}

/** Muscle avec découpe gauche/droite (bloc `muscles.muscles[]`). */
export interface DashboardMuscle {
  code: string // ex. 'vastus_lateralis'
  name: string
  group_code: string
  group_name: string
  body_region: MuscleGroupRegion
  value: number
  sides: { left: number | null; right: number | null }
  /** |L−R|/max(L,R)×100, 1 décimale ; `null` si un côté est manquant. */
  asymmetry_pct: number | null
}

/** Un jour de la heatmap annuelle (bloc `heatmap.days[]`, 365 entrées UTC). */
export interface HeatmapDay {
  date: string // 'YYYY-MM-DD' (UTC)
  session_count: number
  duration_s: number
}

/** Case de la grille heatmap ; `null` = rembourrage hors fenêtre (avant lundi / après dimanche). */
export type HeatmapCell = HeatmapDay | null

/** Colonne de la heatmap : une semaine, lundi en tête, 7 cases. */
export type HeatmapWeek = HeatmapCell[]
