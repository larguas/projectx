/**
 * Feature tableau de bord (portage mobile de
 * `frontend/src/features/dashboard/`).
 *
 * Agrégations serveur uniquement (`GET /athletes/{pk}/summary/`) : le mobile
 * affiche ce que le backend fournit — compteurs, durées, tendance, heatmap,
 * équilibre G/D, séances à examiner — sans rien recourir ni recalculer.
 */
export {
  getAthleteSummary,
  listRecentSessions,
  DASHBOARD_RECENT_SESSIONS,
  type DashboardPeriod,
  type BackendMetricId,
  type SummaryParams,
} from './summaryApi';
export { useDashboardSummary, useRecentSessions } from './useDashboard';
export { StatCards, type StatCardState } from './cards/StatCards';
export { TrendCard } from './cards/TrendCard';
export { DailyActivityCard, HeatmapCard } from './cards/ActivityCards';
export { MuscleActivityCard, BalanceCard, topBalanceMuscles } from './cards/MuscleCards';
export { AttentionList, RecentSessions } from './cards/SessionCards';
export { BodyMapCard } from './cards/BodyMapCard';