# Feature 10 — Temps réel et notifications

## Objectif
Tenir l'interface à jour en direct (état des séances, progression des analyses,
notifications) sans rechargement. **Aucun échantillon de signal** ne transite
par le web — les événements ne transportent que du méta-état.

## Périmètre
- WebSocket deux routes : `/ws/notifications/` (file de l'utilisateur courant)
  et `/ws/sessions/{id}/` (événements d'une séance).
- Centre de notifications persisté (liste, compteur non lu, marquage lu / tout lu).
- Émissions best-effort, après commit, plaquées sur le cycle de vie existant.

## Hors périmètre
Notifications push mobiles. Signaux de signal en direct (décision frontend n°7).

## Authentification WebSocket (décision)
- Méthode : **paramètre de requête `?token=<access_token>`** (JWT d'accès,
  simplejwt `AccessToken`).
- Justification : un navigateur ne peut poser d'en-tête `Authorization` sur
  l'objet `WebSocket` natif — seules les URL et les sous-protocoles sont
  contrôlables. C'est le même contrôle que les vues REST : signature +
  expiration (blacklist non applicable aux jetons d'accès de 5 minutes).
- Lecture stricte : `token` absent/invalide/expiré → fermeture `4401`.

## Routes WS
- `/ws/notifications/` — `NotificationsConsumer` : room `notifications-{user_id}`.
  Événements : `notification.created`, `grant.requested`, `grant.accepted`,
  `grant.revoked`.
- `/ws/sessions/{id}/` — `SessionConsumer` : room `session-{session_id}`.
  Événements : `session.status_changed`, `ingestion.progress`,
  `analysis.started`, `analysis.progress`, `analysis.succeeded`,
  `analysis.failed`.
- Accès à la route de séance : `selectors.can_read_session` (même contrôle que
  les vues REST, pas de réénumération du permission set).
- Fermetures : `4401` (jeton invalide) / `4404` (séance introuvable) /
  `4403` (lecture refusée).

## Enveloppe et battement de cœur
- Chaque message diffusé est un JSON : `{"type": <event>, "timestamp": <iso>, ...}`.
- Battement de cœur : le client émet `{"type": "ping"}` ; le serveur répond
  `{"type": "pong", "timestamp": ...}` (un navigateur ne peut pas poser de frame
  WS keepalive — ce dialogue est la forme honnête du heartbeat).

## API REST (centre de notifications)
- `GET /api/v1/notifications/` : liste paginée, strictement isolée par
  utilisateur (jamais celle d'un autre ; 404 indistinct sur détail).
- `GET /api/v1/notifications/unread-count/` : `{ count }`.
- `POST /api/v1/notifications/{id}/read/` : marque comme lu (idempotent ; 404
  indistinct).
- `POST /api/v1/notifications/mark-all-read/` : `{ marked }`.

## Modèle
`Notification` — `user` (FK, CASCADE), `type` (`analysis` / `grant`),
`title` (≤ 200), `message`, `object_type` (`session` / `grant`),
`object_id` (UUID nullable), `read_at` (nullable). Indices
`(user, -created_at)` et `(user, read_at)`.

## Émissions (best-effort, après commit)
Toutes les émissions sont enregistrées via `transaction.on_commit` et ne
relèvent jamais d'une exception (log + retour silencieux). Le statut/les
données API sont la source de vérité : un échec d'émission n'altère jamais
l'opération métier. La consommation n'est qu'une **aide à l'invalidation**
(le frontend ré-interroge).

- `session.status_changed` — dans `sessions.services._transition` (changement
  de statut de séance).
- `ingestion.progress` — dans `measurements.services.ingest_block` (après chaque
  lot d'ingestion ; compteurs cumulés + `missing_sequences` via les warnings
  `gap_detected` — non inventés).
- `analysis.started` / `progress` / `succeeded` / `failed` — dans
  `analytics.services.execute_run` (l'analyse est asynchrone côté Celery :
  c'est pourquoi le stack de dev passe par `channels-redis`, partagé entre
  `runserver` et le worker).
  - `analysis.progress` : un événement par flux traité (`stream_index`,
    `total_streams`, `progress` 0→1) — granulaire et honnête, jamais inventé.
- `grant.requested` / `accepted` / `revoked` — dans `teams.services`
  (création/acceptation/révocation de partages, notifications créées pour le
  bénéficiaire/propriétaire).

## Notifications créées
Seulement pour les événements « importants » — jamais par défaut :
- `analysis` → destinataires des notifications de la séance (propriétaire +
  bénéficiaires d'un grant actif porteur de `sessions:read`, coach OU membre
  d'équipe).
- `grant.requested` → coach invité (seul feedback pour un grant `pending`).
- `grant.accepted` → propriétaire du profil sportif.
- `grant.revoked` → coach bénéficiaire.
- `session.status_changed` et `ingestion.progress` → **aucune** notification
  (événements vivants uniquement ; le frontend invalide ses caches).
- Le contenu est en français (comme le reste du produit).

## Câblage (runserver + worker + Vite)
- `config.asgi.py` : `ProtocolTypeRouter` (HTTP via `get_asgi_application`) +
  `URLRouter` (WS). `runserver` sert ASGI.
- `channels-redis` (Redis dev partagé) entre Celery worker et runserver ;
  `InMemoryChannelLayer` en tests.
- Redis : `REDIS_URL` lu dans les settings, `channels_redis` en `hosts`.

## Tests
- `apps/notifications/tests/test_rest.py` : isolation, pagination, unread-count,
  marquage lu (idempotent), marquage global, 404 indistinct.
- `apps/notifications/tests/test_ws.py` : heartbeat ping/pong, isolation par
  utilisateur, accès refusé (4403/4404), notification.created livré,
  session.status_changed livré.

## Critères d'acceptation
- `uv run pytest apps/notifications/tests/` OK.
- `make check` backend OK.
