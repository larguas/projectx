/**
 * Hooks TanStack Query du tableau de bord (portage de
 * `frontend/src/features/dashboard/hooks.ts`).
 *
 * Les agrégations viennent de l'endpoint de synthèse
 * (`GET /athletes/{id}/summary/`) : seul le bloc `trend` varie avec la
 * période / l'indicateur / la zone ; les blocs `sessions`, `daily_activity`,
 * `heatmap` et `muscles` sont fixes côté serveur. Chaque combinaison
 * period/metric/zone a sa propre entrée de cache.
 */

import { useQuery } from '@tanstack/react-query';

import { queryKeys } from '@/api/queryKeys';
import { BACKEND_METRIC_ID_BY_ID } from '@/features/analytics/mapping';
import type { MetricId } from '@/features/analytics/types';

import {
  getAthleteSummary,
  listRecentSessions,
  type BackendMetricId,
  type DashboardPeriod,
  type SummaryParams,
} from './summaryApi';

/**
 * Synthèse de l'athlète (`GET /athletes/{id}/summary/`). Désactivée sans
 * athlète résolu (compte neuf) — la requête resterait « pending »
 * indéfiniment et bloquerait les squelettes.
 */
export function useDashboardSummary(
  athleteId: string | null,
  period: DashboardPeriod = 'month',
  metric: MetricId = 'rms',
  zone?: string | null,
) {
  const id = athleteId ?? '';
  // Les valeurs de `BACKEND_METRIC_ID_BY_ID` sont les ids backend du schéma
  // (table dérivée de `METRIC_ID_BY_BACKEND`, jamais dupliquée).
  const params: SummaryParams = {
    period,
    metric: BACKEND_METRIC_ID_BY_ID[metric] as BackendMetricId,
    ...(zone ? { zone } : {}),
  };
  return useQuery({
    queryKey: [...queryKeys.athleteSummary(id), period, metric, zone ?? null] as const,
    queryFn: () => getAthleteSummary(id, params),
    enabled: athleteId !== null,
  });
}

/** Dernières séances de l'athlète (liste compacte, plus récentes d'abord). */
export function useRecentSessions(athleteId: string | null) {
  const id = athleteId ?? '';
  return useQuery({
    queryKey: [...queryKeys.sessions({ dashboard: true }), id] as const,
    queryFn: () => listRecentSessions(id),
    enabled: athleteId !== null,
  });
}