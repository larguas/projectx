import { api, ApiError, toApiError } from '@/api/client'
import type { components } from '@/api/schema'

type Schemas = components['schemas']

/** Filtres de la liste du journal d'accès (paramètres réels du backend). */
export interface AuditFilters {
  /** Filtre par acteur : « me » (utilisateur courant) ou UUID. */
  actor?: string
  /** Code d'action exact (ex. « access_grant.created »). */
  action?: string
  /** Date ISO de début (incluse). */
  from?: string
  /** Date ISO de fin (incluse). */
  to?: string
  /** « 1 » pour globaliser — personnel uniquement (403 sinon). */
  global?: '1'
  /** Champ de tri (enum réel du backend). */
  sort_by?: 'action' | 'created_at' | 'target_type'
  /** Sens du tri (défaut « asc »). */
  order?: 'asc' | 'desc'
  /** Taille de page (max backend 200). */
  page_size?: number
}

/** Événement du journal d'accès (lecture seule). */
export type PrivacyAuditEvent = Schemas['PrivacyAuditEvent']
/** Ligne paginée du journal d'accès (`GET /privacy/audit/`). */
export type AuditListPage = Schemas['PaginatedPrivacyAuditEventList']
/** Détail d'un job d'export (`GET /privacy/export/{id}/`). */
export type PrivacyExportData = Schemas['PrivacyExport']
/** Accusé de création d'un job d'export (202). */
export type PrivacyExportAccepted = Schemas['PrivacyExportAccepted']
/** Consentements (`GET /privacy/consents/`) : documents requis + mes réponses. */
export type PrivacyConsents = Schemas['PrivacyConsents']
/** Réponse d'acceptation d'un document (`POST /privacy/consents/`). */
export type ConsentAccepted = Schemas['ConsentUpsertResponse']
/** Statut d'un job d'export (même enum que les rapports/imports). */
export type PrivacyExportStatus = Schemas['SessionReportStatusEnum']

type ApiResult<TData> = { data?: TData; error?: unknown; response: Response }

/** Appelle un endpoint et renvoie les données typées (même convention que `grantsApi`). */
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

/** Paramètres de la liste du journal d'accès (objet non littéral : clé stable pour TS). */
function auditQuery(filters?: AuditFilters) {
  const query: Record<string, string | number> = {}
  if (filters?.actor) query.actor = filters.actor
  if (filters?.action) query.action = filters.action
  if (filters?.from) query.from = filters.from
  if (filters?.to) query.to = filters.to
  if (filters?.global) query.global = filters.global
  if (filters?.sort_by) query.sort_by = filters.sort_by
  if (filters?.order) query.order = filters.order
  if (filters?.page_size !== undefined) query.page_size = filters.page_size
  return query
}

/**
 * Journal des accès au compte courant (paginé). Périmètre par défaut côté
 * backend : événements des profils propres ou par l'utilisateur courant.
 * `global` réserve la vue à tous les événements au personnel (403 sinon).
 */
export function listAuditEvents(page = 1, filters?: AuditFilters): Promise<AuditListPage> {
  const query = { page, ...auditQuery(filters) }
  return call(() => api.GET('/api/v1/privacy/audit/', { params: { query } }))
}

/**
 * Demande un export de données (202). Le traitement est asynchrone ; l'état se
 * consulte via {@link getExportJob}. `include_audit` inclut la trace d'audit
 * dans l'archive. Erreurs stables : `forbidden` (403), `validation_error` (400).
 */
export function createExportJob(includeAudit = true): Promise<PrivacyExportAccepted> {
  return call(() => api.POST('/api/v1/privacy/export/', { body: { include_audit: includeAudit } }))
}

/** Détail d'un job d'export (propriétaire seul — 404 indistinct). */
export function getExportJob(id: string): Promise<PrivacyExportData> {
  return call(() => api.GET('/api/v1/privacy/export/{id}/', { params: { path: { id } } }))
}

/**
 * Supprime et anonymise le compte courant (204). Le backend exige un corps
 * ``{"password", "confirmation"}`` — la confirmation métier (« SUPPRIMER ») est
 * renvoyée au backend, jamais vérifiée côté client. Erreurs stables :
 * ``invalid_confirmation`` (400) et ``invalid_password`` (400).
 *
 * NB : le schéma généré déclare ``requestBody?: never`` pour cette route (le
 * corps n'est pas typé par drf-spectacular) — cast explicite documenté ici,
 * plutôt qu'un ``any``.
 */
export async function deleteAccount(password: string, confirmation: string): Promise<void> {
  const deleteAccountRoute = api.DELETE as unknown as (
    route: string,
    init: { body: { password: string; confirmation: string } },
  ) => Promise<{ response: Response; data?: unknown; error?: unknown }>
  let result: { response: Response; data?: unknown; error?: unknown }
  try {
    result = await deleteAccountRoute('/api/v1/privacy/account/', {
      body: { password, confirmation },
    })
  } catch {
    throw ApiError.network()
  }
  if (!result.response.ok) throw toApiError(result.response.status, result.error)
}

/** Consentements : documents requis (version courante) + mes réponses. */
export function getConsents(): Promise<PrivacyConsents> {
  return call(() => api.GET('/api/v1/privacy/consents/'))
}

/**
 * Accepte (ou met à jour) un consentement versionné (200). Erreurs stables :
 * ``validation_error`` (400, document/version inconnus).
 */
export function acceptConsent(document: string, version: string): Promise<ConsentAccepted> {
  return call(() =>
    api.POST('/api/v1/privacy/consents/', {
      body: { document, version } as Schemas['ConsentUpsertRequest'],
    }),
  )
}

/** Route du téléchargement authentifié d'une archive d'export (blob, pas de JSON). */
export function exportDownloadUrl(id: string): string {
  return `/api/v1/privacy/export/${id}/download/`
}
