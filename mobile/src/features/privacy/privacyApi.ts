/**
 * Confidentialité (F20) — client API : journal d'accès, consentements,
 * export RGPD et suppression de compte.
 */

import { File, Paths } from 'expo-file-system';
import * as Sharing from 'expo-sharing';

import { api, toApiError } from '@/api/client';
import { getAccessToken } from '@/auth/sessionStore';
import { env } from '@/lib/env';
import type { components } from '@/api/schema';

type Schemas = components['schemas'];

/** Un événement du journal d'accès (`GET /privacy/audit/`). */
export type PrivacyAuditEvent = Schemas['PrivacyAuditEvent'];
/** Réponse des consentements (`required` + `mine`). */
export type PrivacyConsents = Schemas['PrivacyConsents'];
/** Détail d'un job d'export (`GET /privacy/export/{id}/`). */
export type PrivacyExport = Schemas['PrivacyExport'];

/** Filtres du journal d'accès. */
export interface AuditFilters {
  /** « me » = utilisateur courant ; sinon aucun filtre acteur. */
  actor?: 'me';
  /** Inclure tous les événements (personnel uniquement) : `global=1`. */
  global?: boolean;
  /** Date ISO de début (incluse), ex. « 2026-01-01 ». */
  from?: string;
}

/**
 * Journal d'accès paginé. `athlete_id`/filtres non déclarés dans le schéma
 * généré passent via un objet query non littéral (convention frontend).
 */
export async function listAuditEvents(
  page: number,
  filters: AuditFilters = {},
): Promise<PrivacyAuditEvent[]> {
  const query: Record<string, unknown> = { page, page_size: 50 };
  if (filters.actor) query.actor = filters.actor;
  if (filters.global) query.global = '1';
  if (filters.from) query.from = filters.from;
  const { data, error, response } = await api.GET('/api/v1/privacy/audit/', {
    params: { query },
  });
  if (error || !data) throw toApiError(response.status, error);
  return (data as Schemas['PaginatedPrivacyAuditEventList']).results;
}

/** Consentements : documents requis (version courante) + mes réponses. */
export async function getConsents(): Promise<PrivacyConsents> {
  const { data, error, response } = await api.GET('/api/v1/privacy/consents/');
  if (error || !data) throw toApiError(response.status, error);
  return data as PrivacyConsents;
}

/** Accepte un document légal à sa version courante. */
export async function acceptConsent(document: string, version: string): Promise<void> {
  const { error, response } = await api.POST('/api/v1/privacy/consents/', {
    body: {
      document: document as Schemas['DocumentEnum'],
      version,
    },
  });
  if (error) throw toApiError(response.status, error);
}

/** Demande un export RGPD (202) : la génération est asynchrone. */
export async function createExportJob(includeAudit: boolean): Promise<Schemas['PrivacyExportAccepted']> {
  const { data, error, response } = await api.POST('/api/v1/privacy/export/', {
    body: { include_audit: includeAudit },
  });
  if (error || !data) throw toApiError(response.status, error);
  return data as Schemas['PrivacyExportAccepted'];
}

/** Détail d'un job d'export : statut + `download_url` une fois prêt. */
export async function getExportJob(id: string): Promise<PrivacyExport> {
  const { data, error, response } = await api.GET('/api/v1/privacy/export/{id}/', {
    params: { path: { id } },
  });
  if (error || !data) throw toApiError(response.status, error);
  return data as PrivacyExport;
}

/**
 * Télécharge un export puis l'ouvre dans le menu de partage natif. Le
 * téléchargement porte le jeton Bearer courant (endpoint authentifié).
 */
export async function downloadAndShareExport(exportId: string): Promise<void> {
  const token = getAccessToken();
  if (!token) throw new Error('no_token');

  const url = `${env.apiBaseUrl}/api/v1/privacy/export/${exportId}/download/`;
  const destination = new File(Paths.cache, `export-${exportId}.json`);

  const task = File.createDownloadTask(url, destination, {
    headers: { Authorization: `Bearer ${token}` },
  });
  const downloaded = await task.downloadAsync();
  if (!downloaded) throw new Error('download_failed');

  if (await Sharing.isAvailableAsync()) {
    await Sharing.shareAsync(downloaded.uri, {
      mimeType: 'application/json',
      dialogTitle: 'Export de mes données',
    });
  }
}

/**
 * Suppression du compte (irréversible). Le schéma généré ne déclare pas le
 * corps de `DELETE /privacy/account/` (contrairement au frontend) : on passe
 * par un cast, le backend exige `password` + `confirmation` (constante
 * « SUPPRIMER »). Erreurs stables : `invalid_password`, `invalid_confirmation`.
 */
export async function deleteAccount(password: string, confirmation: string): Promise<void> {
  const deleteRoute = api.DELETE as unknown as (
    route: string,
    init: { body: { password: string; confirmation: string } },
  ) => Promise<{ response: Response; data?: unknown; error?: unknown }>;
  const result = await deleteRoute('/api/v1/privacy/account/', {
    body: { password, confirmation },
  });
  if (!result.response.ok) throw toApiError(result.response.status, result.error);
}