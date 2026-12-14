/**
 * Rapports de séance (F17) — client API et suivi asynchrone.
 *
 * La génération est asynchrone (task Celery côté backend) : on crée le rapport
 * (201), puis on sonde son détail (`GET /reports/{id}/`) jusqu'à `completed`
 * ou `failed` — même pattern que les jobs d'import.
 */

import { useQuery } from '@tanstack/react-query';
import { File, Paths } from 'expo-file-system';
import * as Sharing from 'expo-sharing';

import { api, toApiError } from '@/api/client';
import { queryKeys } from '@/api/queryKeys';
import { getAccessToken } from '@/auth/sessionStore';
import { env } from '@/lib/env';
import type { components } from '@/api/schema';

type Schemas = components['schemas'];

/** Format du rapport demandé (JSON/CSV/PDF). */
export type ReportFormat = Schemas['SessionReportFormatEnum'];
/** Statut d'un rapport (pending/processing/completed/failed). */
export type ReportStatus = Schemas['SessionReportStatusEnum'];
/** Accusé de création d'un rapport (201) : identifiant + statut initial. */
export type ReportAccepted = Schemas['SessionReportAccepted'];
/** Détail d'un rapport (`GET /reports/{id}/`). */
export type ReportData = Schemas['SessionReport'];
/** Ligne de la liste des rapports d'un sportif (`GET /reports/?athlete_id=…`). */
export type ReportListItem = Schemas['SessionReportListItem'];

/** Extensions de fichier par format (noms de fichiers lisibles). */
const FORMAT_EXTENSIONS: Record<ReportFormat, string> = {
  json: 'json',
  csv: 'csv',
  pdf: 'pdf',
};

/**
 * Génère un rapport de séance (201). Erreurs stables : `no_analysis` (400,
 * aucun run d'analyse abouti), 404 (séance inconnue ou invisible — indistinct).
 */
export async function createSessionReport(
  sessionId: string,
  format: ReportFormat,
): Promise<ReportAccepted> {
  const { data, error, response } = await api.POST('/api/v1/sessions/{id}/reports/', {
    params: { path: { id: sessionId } },
    body: { format },
  });
  if (error || !data) throw toApiError(response.status, error);
  return data;
}

/**
 * Liste paginée des rapports d'un sportif. `athlete_id` est lu manuellement
 * par le backend et n'est pas déclaré dans le schéma généré : on le passe via
 * un objet query non littéral (même convention que le frontend).
 */
export async function listReports(athleteId: string, page = 1): Promise<ReportListItem[]> {
  const query = { page, athlete_id: athleteId };
  const { data, error, response } = await api.GET('/api/v1/reports/', {
    params: { query },
  });
  if (error || !data) throw toApiError(response.status, error);
  return (data as Schemas['PaginatedSessionReportListItemList']).results;
}

/**
 * Détail d'un rapport : statut, `download_url` (``null`` tant que non
 * ``completed``) et erreur lisible si la génération a échoué.
 */
export async function getReport(id: string): Promise<ReportData> {
  const { data, error, response } = await api.GET('/api/v1/reports/{id}/', {
    params: { path: { id } },
  });
  if (error || !data) throw toApiError(response.status, error);
  return data;
}

/**
 * Télécharge un rapport puis l'ouvre dans le menu de partage natif.
 * Le téléchargement porte le jeton Bearer courant (endpoint authentifié).
 */
export async function downloadAndShareReport(
  reportId: string,
  format: ReportFormat,
): Promise<void> {
  const token = getAccessToken();
  if (!token) {
    throw new Error('no_token');
  }

  const url = `${env.apiBaseUrl}/api/v1/reports/${reportId}/download/`;
  const destination = new File(Paths.cache, `rapport-${reportId}.${FORMAT_EXTENSIONS[format]}`);

  const task = File.createDownloadTask(url, destination, {
    headers: { Authorization: `Bearer ${token}` },
  });
  const downloaded = await task.downloadAsync();
  if (!downloaded) {
    throw new Error('download_failed');
  }

  if (await Sharing.isAvailableAsync()) {
    await Sharing.shareAsync(downloaded.uri, {
      mimeType: format === 'pdf' ? 'application/pdf' : 'text/plain',
      dialogTitle: 'Rapport de séance',
    });
  }
}

/** Intervalle de sondage tant que le rapport est en cours. */
const POLL_INTERVAL_MS = 3000;

/** Statuts « en cours » : le polling continue. */
const ACTIVE_STATUSES: readonly ReportStatus[] = ['pending', 'processing'];

/**
 * Suit un rapport de séance : le `refetchInterval` n'est actif que pendant
 * `pending`/`processing` (0 sinon — le polling s'arrête de lui-même à la fin
 * du traitement).
 */
export function useReport(reportId: string | null) {
  const query = useQuery({
    queryKey: queryKeys.report(reportId ?? 'none'),
    enabled: reportId != null,
    queryFn: () => getReport(reportId as string),
    refetchInterval: (current) => {
      const status = current.state.data?.status;
      return status && ACTIVE_STATUSES.includes(status) ? POLL_INTERVAL_MS : 0;
    },
  });

  const data = query.data;
  const isProcessing = !data ? query.isPending : ACTIVE_STATUSES.includes(data.status);

  return { data, isProcessing, error: query.error, refetch: query.refetch };
}