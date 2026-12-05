/**
 * F18 — Types des événements du service temps réel (feature 10 backend).
 *
 * Aucun échantillon de signal ne transite par le web : les événements ne
 * transportent que des événements de domaine (clés stables décrites dans
 * `backend/docs/10-realtime-notifications.md`). La source de vérité est le
 * backend — l'interface les consomme pour invalider les caches TanStack Query,
 * jamais pour maintenir un état parallèle.
 */

/** Types d'événements sur la room de session (`session:{session_id}`). */
export type SessionEventType =
  | 'session.status_changed'
  | 'session.acquisition_paused'
  | 'session.acquisition_resumed'
  | 'session.acquisition_stopped'
  | 'ingestion.progress'
  | 'analysis.started'
  | 'analysis.progress'
  | 'analysis.succeeded'
  | 'analysis.failed'

/** Types d'événements sur la room de notifications (`notifications:{user_id}`). */
export type UserEventType =
  | 'notification.created'
  | 'grant.requested'
  | 'grant.accepted'
  | 'grant.revoked'
  | 'device.connection_changed'

/** Événement de séance (room `session:{session_id}`). */
export interface SessionEvent {
  type: SessionEventType
  timestamp: string
  session_id: string
  /** `session.status_changed` : statut précédent. */
  previous_status?: string
  /** `session.status_changed` : statut courant. */
  status?: string
  /** `ingestion.progress` : blocs reçus dans la plage courante. */
  blocks_received?: number
  blocks_duplicates?: number
  blocks_rejected?: number
  /** Séquences manquantes (warning `gap_detected`) détectées dans cette plage. */
  missing_sequences?: number
  /** `analysis.*` : identifiant du run courant. */
  run_id?: string
  /** `analysis.progress` : 1-based. */
  stream_index?: number
  total_streams?: number
  /** `analysis.progress` : 0 à 1. */
  progress?: number
  /** `analysis.failed` : message d'erreur (tronqué). */
  error?: string
  /** `session.acquisition_*` : état courant de l'acquisition (`recording` / `paused`). */
  state?: string
  /** `session.acquisition_stopped` : vidange relay réussie ? */
  flushed?: boolean
  /** `session.acquisition_stopped` : blocs restant à envoyer côté relay. */
  pending_blocks?: number
}

/** Notification générée côté backend (copie sérialisée). */
export interface RealtimeNotification {
  id: string
  type: string
  title: string
  message: string
  object_type: string
  object_id: string | null
  read_at: string | null
  created_at: string
}

/** Événement adressé à l'utilisateur (room `notifications:{user_id}`).
 *
 * Les sections `device.connection_changed` (P19) portent l'état courant du
 * capteur (`connected`, `battery_level`, `acquisition_state`, `session_id`,
 * `quality`) — le backend reste la source de vérité, l'interface n'en fait
 * que l'invalidation.
 */
export interface UserEvent {
  type: UserEventType
  timestamp: string
  /** `notification.created` : la notification créée (copie). */
  notification?: RealtimeNotification
  /** `grant.*` : identifiant du partage concerné. */
  grant_id?: string
  /** `grant.*` : statut courant du partage. */
  status?: string
  /** `grant.*` : identifiant du sportif concerné. */
  athlete_id?: string
  /** `grant.*` : type de bénéficiaire (`coach` / `team`). */
  grantee_type?: string
  /** `device.connection_changed` : identifiant du capteur visé. */
  device_id?: string
  /** `device.connection_changed` : capteur en ligne ? */
  connected?: boolean
  /** `device.connection_changed` : niveau de batterie (ou null). */
  battery_level?: number | null
  /** `device.connection_changed` : qualité transmise (ou null). */
  quality?: Record<string, unknown> | null
  /** `device.connection_changed` : état d'acquisition courant (ou null). */
  acquisition_state?: string | null
  /** `device.connection_changed` : séance en cours sur le capteur (ou null). */
  session_id?: string | null
}

/** Union des deux événements (discriminée par `type`). */
export type RealtimeEvent = SessionEvent | UserEvent

/** État de connexion du client temps réel. */
export type RealtimeStatus =
  /** Socket ouvert, heartbeats en cours. */
  | 'connected'
  /** Ouverture ou reconnexion en cours (incl. attente du délai). */
  | 'connecting'
  /** Connexion impossible après épuisement des tentatives (repli polling requis). */
  | 'unavailable'
  /** Fermeture propre (déconnexion / jeton expiré définitivement). */
  | 'closed'

/** Garde de type : l'événement vient de la room de séance. */
export function isSessionEvent(event: RealtimeEvent): event is SessionEvent {
  return (
    event.type.startsWith('session.') ||
    event.type.startsWith('ingestion.') ||
    event.type.startsWith('analysis.')
  )
}

/** Garde de type : l'événement vient de la room de notifications. */
export function isUserEvent(event: RealtimeEvent): event is UserEvent {
  return (
    event.type.startsWith('notification.') ||
    event.type.startsWith('grant.') ||
    event.type.startsWith('device.')
  )
}
