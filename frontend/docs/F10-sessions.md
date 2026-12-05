# F10 — Séances : liste et détail

## Objectif
Consulter et gérer les séances de l'athlète actif : liste filtrable, page de détail, annotations, intégrité des données.

## Pré-requis backend
Feature 06 (séances, canaux, appareils, annotations) ; feature 07 pour les statistiques d'ingestion. Données de démonstration (F02).

## Périmètre
Liste, détail (onglets), annotations, actions d'état, création depuis le web.

## Hors périmètre
Indicateurs et graphiques (F11, F12), rapports (F17), temps réel (F18).

## Écrans
- **`/app/sessions`** : tableau (cartes sur mobile) — date, sportif, exercice, type (entraînement/calibration/test), statut, durée, appareils, placement déclaré ou non, état de l'analyse. Filtres (athlète, statut, dates, exercice, appareil, type, « placement non déclaré ») synchronisés avec l'URL, tri, pagination.
- **`/app/sessions/:id`** avec onglets :
  - **Résumé** : métadonnées (source `pc/import` par défaut — le web pilote l'acquisition relayée PC —, version du protocole, début/fin), statut, placement utilisé (lien vers F09), appareils et rôles, canaux (muscle, côté, type, unités), avertissements (`setup_not_declared`, etc.).
  - **Analyse** (F11) et **Signaux** (F12) : emplacements prêts, contenu ajouté par ces features.
  - **Annotations** : liste triée par temps (`set_start`, `rep_start`, `note`, `artifact`, `sync_pulse`…), création/édition/suppression (autorisées pendant et après la séance, pas sur une séance annulée), affichage d'un `artifact` comme zone à exclure.
  - **Intégrité des données** : blocs reçus, séquences manquantes, échantillons déclarés perdus, par appareil (`GET /sessions/{id}/ingestion/`), présenté de façon transparente et non alarmiste.
- **Actions** (selon l'état et les droits) : annuler une séance, démarrer/terminer lorsque l'état le permet, avec confirmation ; **pause/reprise** de l'acquisition (`recording`) sans confirmation (réversible). Les transitions invalides renvoyées par le backend (`409`) sont expliquées ; une erreur `sensor_offline` (capteur hors ligne / relay absent) est expliquée comme telle.
- **État d'acquisition** (P19) : le détail lit les capteurs de la séance (`GET /devices/{id}/`) et affiche l'état d'acquisition du relay — `recording`/`paused`/`idle` — + la qualité, **uniquement** pour l'acquisition de cette séance (`session_id` matchant). Les événements `session.acquisition_paused|resumed|stopped` rafraîchissent détail + capteurs.
- **Nouvelle séance** (formulaire) : sportif, type, exercice ou entraînement, placement (proposition « même placement que la dernière fois »), appareils — **filtrés aux capteurs en ligne** (un capteur hors ligne disparaît du choix). Le formulaire sert à créer/planifier depuis le web — c'est le **frontend web** qui pilote toute la séance (démarrage, pause, arrêt, annulation) ; le relay ne l'orchestre pas.
- **Alerte placement** : quand un placement est choisi, ses canaux sont inspectés — un canal rattaché à un capteur **hors ligne ou introuvable** déclenche une alerte nommée dans le formulaire (`role="alert"`). Le backend reste l'autorité (`sensor_offline` en 409 au démarrage) : l'alerte informe l'opérateur sans bloquer la création de la séance.

## Tâches
- [x] Pages, filtres liés à l'URL, pagination du backend, mise en cache TanStack Query avec invalidation après chaque action.
- [x] Tri serveur de la liste (`sort_by` + `order`, URL `?sort=…&order=…`) ; récupération silencieuse du `400 invalid_sort` (paramètres retirés, liste rechargée sans tri).
- [x] Onglets avec chargement différé, structure prête pour F11/F12.
- [x] CRUD des annotations avec droits (`sessions:write`) et gestion des `403`/`409`.
- [x] Composants `StatusBadge` et mentions « placement non déclaré » / « calibration non applicable » cohérents.
- [x] Vue d'intégrité des données (tableau par appareil, séquences manquantes listées). Écart : `GET /sessions/{id}/ingestion/` est absent du contrat OpenAPI — l'onglet affiche un état honnête « disponible prochainement », sans mock (voir `docs/MOCKS.md`).
- [x] États vide (« Aucune séance — connectez votre capteur » avec lien vers l'aide au module PC), chargement, erreur. Écart : aucune page d'aide au module PC n'existe dans l'app — état vide en message seul, sans lien.
- [x] Captures Playwright (liste et détail, clair/sombre, desktop/mobile).

## Tests
- Filtres, tri, pagination, URL partageable.
- Détail : séance avec/sans placement, séance multi-appareils, séance annulée (annotations refusées).
- Annotations : création pendant/après, droits, suppression.
- Intégrité : séquences manquantes affichées.
- **E2E contre le vrai backend** avec les séances de démonstration.

## Critères d'acceptation
- On retrouve les séances simulées, on ouvre le détail, on ajoute une annotation, on voit l'intégrité des données.
- `make check` passe.
