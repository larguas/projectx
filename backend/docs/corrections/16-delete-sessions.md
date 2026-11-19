# 16 — Suppression de séance (`DELETE /sessions/{id}/`) avec dégel du setup

## Problème constaté

Aucune opération d'API ne permettait de supprimer une séance : `SessionDetailView`
n'exposait que `GET` et `PATCH`. Deux conséquences concrètes :

- aucune façon de nettoyer une séance sans objet (séance de test, doublon) —
  ses canaux, appareils, annotations et signaux bruts restaient en base et sur
  disque indéfiniment ;
- un setup figé par une séance (`used_at` posé à la création, cf. doc 15) ne
  pouvait jamais être défigé : tant que la dernière séance qui le référençait
  existait — même sans intérêt —, `is_used` restait `true`, `editable` restait
  `false` pour tout le monde, et la seule issue était de créer une nouvelle
  version du setup.

## Correction

Nouveau service `delete_session(user, session_pk)` dans
`apps/sessions/services.py`, sur la même convention que les transitions
(`select_for_update` sur la ligne séance dans un `transaction.atomic`) :

1. **Droit d'écriture** : `_assert_write_access` (scope `sessions:write`) →
   `forbidden` (403) sinon ;
2. **Précontrôle des runs d'analyse** : `AnalysisRun.session` est en PROTECT —
   sans contrôle explicite, la collecte de suppressions lèverait
   `ProtectedError` (500). Le précontrôle renvoie proprement
   `has_analysis_runs` (409) ; le verrou ligne (KEY SHARE tenu par
   `select_for_update`) le rend fiable contre une création de run concurrente,
   bloquée par la contrainte FK tant que le verrou est tenu ;
3. **Nettoyage des signaux bruts** : `RawStore.delete(session_id)` (segments +
   fichiers consolidés) AVANT la suppression DB — un échec disque propage et
   annule toute l'opération, aucune orpheline ;
4. **Suppression DB** : `session.delete()` — CASCADE sur canaux / appareils /
   annotations, segments / blocs / fichiers bruts / stats d'ingestion,
   `SET_NULL` sur `Calibration.source_session` ;
5. **Défige du setup** : si AUCUNE autre séance ne référence le setup
   (`Session.objects.exclude(pk=...).filter(setup_id=...)` vide), mise à jour
   EN BASE ciblée `used_at=None` — jamais de `save()` (un setup figé refuse
   d'être sauvegardé au niveau modèle, cf. doc 05b). Le setup reste figé tant
   qu'une autre séance l'utilise.

Côté vue (`apps/sessions/views.py`) : `SessionDetailView` hérite désormais de
`generics.RetrieveUpdateDestroyAPIView` (et non plus `RetrieveUpdateAPIView`) et
porte une méthode `destroy()` avec `@extend_schema(responses={204: None})`. La
classe de base est le point subtil : DRF dispatche via
`getattr(self, request.method.lower())`, c'est-à-dire la méthode HTTP `delete` —
seule `RetrieveUpdateDestroyAPIView` fournit ce pont `delete() → destroy()` ;
un override `destroy()` posé sur `RetrieveUpdateAPIView` restait inaperçu (405).

L'événement d'audit `session.deleted` est tracé au niveau VUE, après succès du
service — même convention que `DeviceDetailView.destroy` et les événements de
transition (`session.started/completed/cancelled`). Le code d'erreur
`has_analysis_runs` → 409 est ajouté à `_ERROR_STATUS`.

Fichiers touchés : `apps/sessions/services.py`, `apps/sessions/views.py`
(+ tests dans `apps/sessions/tests/test_api_delete.py` + régénération de
`openapi.yaml`).

## Contrat API

- `DELETE /api/v1/sessions/{id}/` (opération `sessions_destroy`) :
  - **204** No Content — séance supprimée (signaux bruts compris) ; le setup
    rattaché est défigé s'il n'est plus référencé par aucune autre séance ;
  - **403** `forbidden` — pas de droit d'écriture sur le sportif (grant en
    lecture seule, ni propriétaire ni superutilisateur) ;
  - **404** `not_found` — séance inexistante ou non visible pour le demandeur ;
  - **409** `has_analysis_runs` — au moins un run d'analyse rattaché à la
    séance (le PROTECT sur `AnalysisRun.session` est ainsi signalé proprement).
- Audit : `session.deleted` tracé pour TOUS les acteurs ayant le droit
  (propriétaire, grant `sessions:write`, membre d'équipe via grant d'équipe,
  superutilisateur).

## Tests

Nouveau fichier `apps/sessions/tests/test_api_delete.py` (16 tests) :

- `TestSessionDeletePermissions` — refus anonyme (401), suppression du
  propriétaire avec audit, grant en lecture seule → 403, absence de grant →
  404, grant d'écriture → suppression + audit, membre d'équipe via grant
  d'équipe, superutilisateur ;
- `TestSessionDeleteCascade` — cascade des lignes rattachées (canaux,
  appareils, annotations), retrait des signaux bruts du disque, succès sans
  données brutes ;
- `TestSessionDeleteWithAnalysisRuns` — 409 `has_analysis_runs` dès qu'un run
  existe, suppression autorisée sans run, et le contrôle de permission (403)
  précède le contrôle des runs pour un grant en lecture seule ;
- `TestSessionDeleteUnfreezesSetup` — défige du setup quand la dernière séance
  est supprimée (`used_at` remis à `null`), setup resté figé tant qu'une autre
  séance le référence, séance sans setup supprimée sans incident.

La vérification du schéma est assurée par `make schema-check` : l'opération
`sessions_destroy` figure désormais sur `/api/v1/sessions/{id}/`.

## À savoir côté frontend

- Relancer `make api-client` : le client généré gagne l'opération
  `sessionsDestroy` (`DELETE /api/v1/sessions/{id}/`, réponse 204 sans corps).
- Après un DELETE réussi, si la séance était la dernière à référencer son
  setup, celui-ci est défigé : refetcher (ou mettre à jour localement) le
  setup — `used_at: null`, `is_used: false`, et `editable` redevient `true`
  pour les porteurs d'écriture (cohérent avec la doc 15).
- Une séance portant des runs d'analyse n'est pas supprimable : traiter le 409
  `has_analysis_runs`. À ce jour, aucune opération de suppression de run
  n'est exposée par l'API (`analytics_run_detail` est en lecture seule) — la
  libération d'une telle séance passe par une suppression côté admin/ORM.
