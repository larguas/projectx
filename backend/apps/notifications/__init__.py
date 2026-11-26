"""App ``notifications`` — feature 10 : temps réel et centre de notifications.

Le module transporte UNIQUEMENT des événements de domaine (état de séance,
progression d'analyse, progression d'ingestion, notifications, événements de
partage) — jamais d'échantillons de signal (décision n°7/du spec front).

Deux points d'entrée WebSocket, tous authentifiés par JWT (paramètre d'URL
``?token=<access_token>`` : un navigateur ne peut pas poser d'en-tête
``Authorization`` sur l'objet ``WebSocket``) :

- ``/ws/notifications/`` — file de la room ``notifications-{user_id}`` :
  ``notification.created`` et les événements ``grant.*`` adressés à
  l'utilisateur courant.
- ``/ws/sessions/{session_id}/`` — room ``session-{session_id}`` :
  ``session.status_changed``, ``ingestion.progress`` et la séquence
  ``analysis.started|progress|succeeded|failed`` de la séance. Autorisée si
  le demandeur peut lire la séance (``sessions:read``, même contrôle que les
  vues REST — ``selectors.can_read_session``).

Les événements sont émis best-effort APRÈS commit de la transaction (jamais
bloquants pour l'opération métier) et ne dupliquent aucun état serveur : le
frontend (TanStack Query) ré-interroge ce que les événements invalident.
"""
