/**
 * Accès API du tableau de bord — endpoints existants uniquement :
 * `GET /athletes/{pk}/summary/` (agrégations serveur, F13) et
 * `GET /sessions/` (liste compacte des dernières séances).
 *
 * Règle d'architecture : les agrégations (compteurs, durées, tendance,
 * séances à examiner) sont calculées côté serveur ; le mobile n'affiche que
 * ce que le backend fournit — il ne recalcule rien (réserves `caveats`
 * comprises).
 */

import { api, toApiError } from '@/api/client';
import type { components } from '@/api/schema';

type AthleteSummary = components['schemas']['AthleteSummary'];
type SessionList = components['schemas']['SessionList'];

/** Fenêtre glissante de la tendance (valeurs du paramètre `period`). */
export type DashboardPeriod = 'week' | 'month' | 'quarter';

/**
 * Ids de métrique BACKEND acceptés par l'endpoint de synthèse (union du
 * schéma généré) — les valeurs de `BACKEND_METRIC_ID_BY_ID` sont exactement
 * ces ids (documenté dans `features/analytics/mapping.ts`).
 */
export type BackendMetricId =
  | 'rms'
  | 'mav'
  | 'iemg'
  | 'peak'
  | 'mean_freq'
  | 'median_freq'
  | 'zero_crossing_rate'
  | 'waveform_length';

/** Nombre de lignes de la liste compacte « Dernières séances » (une page). */
export const DASHBOARD_RECENT_SESSIONS = 5;

/** Paramètres de la synthèse (seul le bloc `trend` varie avec eux). */
export interface SummaryParams {
  period: DashboardPeriod;
  /** Id de métrique BACKEND (ex. `rms`, `median_freq`). */
  metric: BackendMetricId;
  /** Code du groupe musculaire ciblé (`null` = tendance globale). */
  zone?: string | null;
}

/** Synthèse du tableau de bord d'un athlète (`GET /athletes/{pk}/summary/`). */
export async function getAthleteSummary(
  athleteId: string,
  params: SummaryParams,
): Promise<AthleteSummary> {
  const { data, error, response } = await api.GET('/api/v1/athletes/{athlete_pk}/summary/', {
    params: {
      path: { athlete_pk: athleteId },
      query: {
        period: params.period,
        metric: params.metric,
        ...(params.zone ? { zone: params.zone } : {}),
      },
    },
  });
  if (error) throw toApiError(response.status, error);
  return data as AthleteSummary;
}

/**
 * Dernières séances de l'athlète (liste compacte du dashboard) : une seule
 * page, les plus récentes d'abord (`sort_by=created_at`, `order=desc`).
 */
export async function listRecentSessions(athleteId: string): Promise<SessionList[]> {
  const { data, error, response } = await api.GET('/api/v1/sessions/', {
    params: {
      query: {
        athlete: athleteId,
        page: 1,
        page_size: DASHBOARD_RECENT_SESSIONS,
        sort_by: 'created_at',
        order: 'desc',
      },
    },
  });
  if (error) throw toApiError(response.status, error);
  return (data?.results ?? []) as SessionList[];
}