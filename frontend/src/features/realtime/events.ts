/**
 * F18 — Mappage événement → invalidation des caches TanStack Query.
 *
 * Les événements ne transportent aucun échantillon de signal : ils invalident
 * la/les requête(s) concernée(s) ; le backend reste la source de vérité. La
 * limitation de fréquence (≤ 4 mises à jour/s, voir `createThrottle`) est
 * appliquée par l'appelant (`useSessionEvents` / le `RealtimeProvider`), pas
 * ici — cette fonction est pure et testable.
 */

import type { QueryClient } from '@tanstack/react-query'

import { queryKeys } from '@/api/queryKeys'
import type { RealtimeEvent } from './types'
import { isSessionEvent } from './types'

/**
 * Invalidations déclenchées par un événement de séance, en ordre stable.
 * Retourne la liste de clés à invalider (sans exécuter quoi que ce soit) —
 * testable et composable.
 */
export function sessionInvalidationKeys(event: RealtimeEvent): readonly (readonly unknown[])[] {
  if (!isSessionEvent(event)) return []
  // Clé « toutes les fenêtres de signaux de la séance » : préfixe des clés
  // `signals.window(...)` — invalide l'aperçu en cours sans toucher aux
  // autres séances (l'onglet Signaux se rafraîchit alors seul).
  const signalsOfSession = [...queryKeys.signals.all, event.session_id] as const
  switch (event.type) {
    case 'session.status_changed':
      // Le détail de la séance + toute la liste (statut visible dans les lignes).
      // La fin d'enregistrement change aussi la SOURCE des signaux (segments →
      // fichiers consolidés) : l'aperçu doit se rafraîchir une fois.
      return [queryKeys.sessions.detail(event.session_id), queryKeys.sessions.all, signalsOfSession]
    case 'session.acquisition_paused':
    case 'session.acquisition_resumed':
      // L'acquisition n'a pas changé de statut : la liste n'en bouge pas, mais le
      // détail (panneau d'acquisition) et le capteur (état d'acquisition) se rafraîchissent.
      return [queryKeys.sessions.detail(event.session_id), queryKeys.devices.all]
    case 'session.acquisition_stopped':
      return [
        queryKeys.sessions.detail(event.session_id),
        queryKeys.sessions.all,
        queryKeys.devices.all,
      ]
    case 'ingestion.progress':
      // Le bandeau lit aussi `ingestion.progress` (et les stats par flux) —
      // on invalidate le détail (pour le statut) et les statistiques d'ingestion.
      // L'aperçu des signaux suit l'ingestion en direct (≤ 4/s via le throttle).
      return [
        queryKeys.sessions.detail(event.session_id),
        queryKeys.sessions.ingestion(event.session_id),
        signalsOfSession,
      ]
    case 'analysis.started':
    case 'analysis.progress':
      return [
        queryKeys.analytics.current(event.session_id),
        queryKeys.analytics.runs(event.session_id),
        queryKeys.sessions.detail(event.session_id),
      ]
    case 'analysis.succeeded':
    case 'analysis.failed':
      return [
        queryKeys.analytics.current(event.session_id),
        queryKeys.analytics.runs(event.session_id),
        queryKeys.sessions.detail(event.session_id),
        queryKeys.dashboard.all, // la liste « dernières séances » du tableau de bord
      ]
    default:
      return []
  }
}

/**
 * Invalidations déclenchées par un événement utilisateur, en ordre stable.
 */
export function userInvalidationKeys(event: RealtimeEvent): readonly (readonly unknown[])[] {
  switch (event.type) {
    case 'notification.created':
      return [queryKeys.notifications.all]
    case 'grant.requested':
    case 'grant.accepted':
    case 'grant.revoked':
      // Changer un partage modifie aussi les consultations liées (partages/listes).
      return [queryKeys.notifications.all, queryKeys.grants.all]
    case 'device.connection_changed':
      // La connexion d'un capteur change : la liste des capteurs (et son détail)
      // reflète l'état en ligne/hors ligne.
      return [queryKeys.devices.all]
    default:
      return []
  }
}

/** Exécute toutes les invalidations correspondant à un événement (best-effort). */
export function invalidateForEvent(queryClient: QueryClient, event: RealtimeEvent): void {
  const keys = isSessionEvent(event) ? sessionInvalidationKeys(event) : userInvalidationKeys(event)
  for (const key of keys) {
    void queryClient.invalidateQueries({ queryKey: key })
  }
}
