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
