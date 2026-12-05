# F18 — Temps réel et notifications

## Objectif
Tenir l'interface à jour sans rechargement : état des séances, progression des analyses, notifications. **Aucun échantillon de signal** ne transite par le web (voir index, décision 7).

## Pré-requis backend
Feature 10 : WebSocket `/ws/sessions/{id}/` et `/ws/notifications/` (authentification par JWT), `notifications` (liste, lecture).

## Périmètre
Client WebSocket, intégration aux requêtes, centre de notifications, bandeaux de progression.

## Hors périmètre
Notifications push mobiles.

## Client WebSocket
- Connexion via le proxy `/ws`, authentification selon la méthode documentée par le backend ; reconnexion avec attente exponentielle et gigue ; ré-authentification quand le jeton est renouvelé ; battements de cœur ; fermeture propre à la déconnexion.
- Événements typés (P19) : `session.status_changed`, `session.acquisition_paused|resumed|stopped`, `ingestion.progress`, `analysis.started|progress|succeeded|failed`, `grant.requested|accepted|revoked`, `device.connection_changed`.
- Les événements **invalident** ou **mettent à jour** les caches TanStack Query concernés (pas d'état parallèle).
- Contrat d'invalidation (P19) : `session.status_changed` → détail + liste des séances · `session.acquisition_paused`/`resumed` → détail + liste des capteurs · `session.acquisition_stopped` → détail + liste des séances + liste des capteurs · `device.connection_changed` → liste des capteurs.
- Mise à jour de l'interface limitée (≤ 4 par seconde) ; **repli sur interrogation périodique** si la connexion WebSocket est impossible.

## Interface
- **Bandeau de séance en cours** (détail d'une séance) : « Séance en cours — N blocs reçus — M trous » en direct ; passage fluide à « terminée » puis « analyse en cours (x %) » puis résultats.
- **Notifications** : cloche avec compteur, panneau déroulant, page dédiée, marquer comme lu / tout lire, lien direct vers l'objet concerné ; toasts discrets pour les événements importants (analyse terminée, partage reçu/révoqué).
- Indicateur de connexion temps réel discret (connecté/reconnexion).

## Tâches
- [x] `RealtimeProvider` + hooks (`useSessionEvents`, hooks de notifications dans `features/notifications/hooks.ts`), types d'événements dérivés de la documentation du backend.
- [x] Mappage événements → invalidations de requêtes, avec limitation de fréquence (≤ 4/s).
- [x] Centre de notifications et bandeaux de progression.
- [x] Gestion du cycle de vie (onglet en arrière-plan, reprise, jeton expiré, plusieurs onglets).
- [x] Repli par interrogation périodique.
- [x] Captures Playwright.

## Tests
- Faux serveur WebSocket (`fakeWebSocket.ts`) : événements reçus, reconnexion, jeton renouvelé, repli.
- Invalidations correctes des requêtes ; limitation de fréquence.
- Notifications : isolation par utilisateur, marquage lu.
- **E2E contre le vrai backend** : la séance est pilotée par API (page ouverte, onglet de séance) — voir `e2e/f18-realtime-notifications.spec.ts`. (`make simulate` n'existe pas ; l'E2E pilote la séance par `page.request`.)

## Critères d'acceptation
- Pendant une séance simulée, le détail de la séance se met à jour seul jusqu'aux résultats.
- `make check` passe.
