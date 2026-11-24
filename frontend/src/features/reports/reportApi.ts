import { api, ApiError, toApiError } from '@/api/client'
import type { components } from '@/api/schema'

type Schemas = components['schemas']

/** Format du rapport demandé (JSON/CSV/PDF). */
export type ReportFormat = Schemas['SessionReportFormatEnum']
/** Statut d'un rapport (même enum que les jobs d'import : pending/processing/completed/failed). */
export type ReportStatus = Schemas['SessionReportStatusEnum']
/** Accusé de création d'un rapport (201) : identifiant + statut initial. */
export type ReportAccepted = Schemas['SessionReportAccepted']
/** Détail d'un rapport (`GET /reports/{id}/`) — alimente le suivi et le téléchargement. */
export type ReportData = Schemas['SessionReport']
/** Ligne de la liste des rapports d'un sportif (`GET /reports/?athlete_id=…`). */
export type ReportListItem = Schemas['SessionReportListItem']
/** Page paginée des rapports (tri `created_at` décroissant côté serveur). */
export type ReportListPage = Schemas['PaginatedSessionReportListItemList']

type ApiResult<TData> = { data?: TData; error?: unknown; response: Response }

/** Appelle un endpoint et renvoie les données typées (même convention que `sessionApi`). */
async function call<TData>(fn: () => Promise<ApiResult<TData>>): Promise<TData> {
  let result: ApiResult<TData>
  try {
    result = await fn()
  } catch {
    throw ApiError.network()
  }
  if (!result.response.ok || result.data === undefined) {
    throw toApiError(result.response.status, result.error)
  }
  return result.data
}

/**
 * Génère un rapport de séance (201). Le traitement est asynchrone (task Celery) ;
 * l'état se consulte via {@link getReport}. Erreurs stables : `no_analysis` (400,
 * aucun run d'analyse abouti), 404 (séance inconnue ou invisible — indistinct).
 */
export function createSessionReport(
  sessionId: string,
  format: ReportFormat,
): Promise<ReportAccepted> {
  return call(() =>
    api.POST('/api/v1/sessions/{id}/reports/', {
      params: { path: { id: sessionId } },
      body: { format },
    }),
  )
}

/**
 * Liste paginée des rapports d'un sportif. `athlete_id` est lu manuellement par
 * le backend et n'est pas déclaré dans le schéma généré : on le passe donc via
 * un objet query non littéral — TS accepte la clé supplémentaire (pas de
 * vérification de propriétés excédentaires sur une variable) et openapi-fetch
 * sérialise toutes les clés à l'exécution.
 */
export function listReports(athleteId: string, page = 1): Promise<ReportListPage> {
  const query = { page, athlete_id: athleteId }
  return call(() => api.GET('/api/v1/reports/', { params: { query } }))
}

/**
 * Détail d'un rapport : statut, `download_url` (``null`` tant que non ``completed``)
 * et erreur lisible si la génération a échoué. 404 indistinct si inconnu/invisible.
 */
export function getReport(id: string): Promise<ReportData> {
  return call(() => api.GET('/api/v1/reports/{id}/', { params: { path: { id } } }))
}
