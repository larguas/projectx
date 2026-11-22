/**
 * F13 — Modèles d’affichage du tableau de bord.
 *
 * Les données viennent des endpoints existants (liste des séances + run «
 * courant » par séance) : rien n’est recalculé ici, on n’agrège que de petits
 * volumes côté client (périmètre F13 : ≤ 50 séances ; au-delà, un endpoint de
 * synthèse est nécessaire — voir index). Les réserves (`caveats`) et avertisse-
 * ments restent ceux du backend, affichés tels quels par les composants.
 */

import type { SessionAnalytics } from '@/features/analytics/types'
import type { SessionListRow } from '@/features/sessions/sessionApi'

/** Fenêtre glissante (en jours) des statistiques et de la tendance. */
export type DashboardPeriod = 'week' | 'month' | 'quarter'

/** Nombre de jours par fenêtre (glissante, pas calendrier). */
export const PERIOD_DAYS: Record<DashboardPeriod, number> = {
  week: 7,
  month: 30,
  quarter: 90,
}

/** Statistiques agrégées depuis les lignes de liste des séances (affichage seulement). */
export interface DashboardStats {
  /** Séances créées sur les 7 derniers jours. */
  weekCount: number
  /** Séances créées sur les 30 derniers jours. */
  monthCount: number
  /** Durée cumulée (s) des séances avec début ET fin ; `null` = aucune mesurable. */
  totalDurationS: number | null
  /** Séance la plus récente (`created_at`) ; `null` si aucune séance. */
  lastSession: SessionListRow | null
  /** Séances à examiner : échouées ou avec au moins un avertissement backend. */
  attentionCount: number
}

/** Point de la tendance : valeur d’un indicateur pour une séance (moyenne des canaux). */
export interface TrendPoint {
  sessionId: string
  /** `created_at` de la séance (ISO) — le formatage vit au niveau affichage. */
  date: string
  /** Valeur fournie par le backend ; les points non calculables sont exclus. */
  value: number
}

/** Signaux d’onboarding, tous dérivés de l’état réel du serveur. */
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

/** Étapes de la checklist, dans l’ordre du parcours de démarrage. */
export type OnboardingStepId = 'profile' | 'device' | 'pcClient' | 'firstSession'

/** Checklist dérivée de l’état réel — jamais d’un état local arbitraire. */
export interface OnboardingState {
  steps: Array<{ id: OnboardingStepId; done: boolean }>
  allDone: boolean
}

/** Run « courant » par séance (`null` = aucun run réussi, 404 `no_run`). */
export type RunsBySessionId = ReadonlyMap<string, SessionAnalytics | null>
