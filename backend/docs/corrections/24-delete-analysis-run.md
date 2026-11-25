# 24 — Suppression d'un run d'analyse (`DELETE /api/v1/analytics/{id}/`)

Écart signalé côté frontend (F11/F17) : aucune opération d'API ne permettait de
supprimer un run d'analyse — `analytics_run_detail` était en lecture seule. Comme
`AnalysisRun.session` est en PROTECT, une séance terminée (qu'une analyse
automatique, feature 09/07, crée toujours) ne pouvait donc **jamais** être
supprimée par l'API (`has_analysis_runs`, 409 — cf. doc 16) : elle était
immuable, et le nettoyage E2E des imports (F17) restait best-effort.

## Correction

Nouvelle opération `DELETE /api/v1/analytics/{id}/`, exposée par
`AnalysisRunDetailView` (`apps/analytics/views.py`) — la route existante du
spec (`GET`) porte désormais aussi la suppression, même motif que doc 16 :
`RetrieveUpdateDestroyAPIView` n'expose pas le pont `delete() → destroy()`
quand la vue hérite de `GenericAPIView` (qui n'en a pas connaissance) ; ici la
vue porte une méthode `destroy()` + `delete = destroy` (alias), même motif que
la vue de séance. Documentée via `@extend_schema(operation_id="analytics_run_destroy", request=None, responses={204: None})`.

- Nouveau service `delete_run(user, run_pk)` dans `apps/analytics/services.py` :
  1. chargement du run (`select_related("session__athlete")`) — absent →
     `not_found` (404) ;
  2. droit d'**écriture** du demandeur sur le sportif (scope `sessions:write` —
     même règle que la suppression de séance, doc 16 : qui peut supprimer la
     séance peut supprimer ses runs) → `forbidden` (403) sinon ;
  3. **nettoyage des fichiers traités AVANT la suppression DB** : pour chaque
     `ProcessedFile`, `unlink` du fichier (`get_raw_store().root /
     storage_path`). Un fichier absent est toléré (`FileNotFoundError` + log
     warning) ; tout autre échec OS propage et annule la transaction (même
     sémantique storage-first que la suppression de séance). Le répertoire du
     run (`processed/{session_id}/{run_pk}`) est alors retiré **au mieux** si
     vidé (rmdir ignoré s'il est non vide ou absent — le répertoire de séance
     reste pour la suppression future de la séance) ;
  4. `run.delete()` dans la même transaction — cascade sur
     `AnalyticsResult` et `ProcessedFile` ; le drapeau `is_pinned` n'a aucun
     effet (un run épinglé se supprime tel quel).
- Côté vue : visibilité stricte avant écriture — la séance doit être lisible au
  scope `analytics:read` (sinon **404**, existence jamais révélée) puis le droit
  d'écriture requis (sinon **403**). L'événement d'audit
  `analysis_run.deleted` est tracé au niveau VUE après succès (acteur, cible,
  sportif — même convention que `session.deleted`).

Fichiers touchés : `apps/analytics/services.py`, `apps/analytics/views.py`
(+ tests dans `apps/analytics/tests/test_api_run_delete.py` + régénération de
`openapi.yaml`).

## Contrat API

- `DELETE /api/v1/analytics/{id}/` (opération `analytics_run_destroy`) :
  - **204** No Content — run supprimé (résultats, fichiers traités et fichiers
    disque compris) ;
  - **403** `forbidden` — pas de droit d'écriture sur le sportif (grant en
    lecture seule, ni propriétaire ni superutilisateur) ; le run survit ;
  - **404** `not_found` — run inexistant, séance non visible (existence non
    révélée) ou demandeur sans `analytics:read` ;
  - **401** — anonyme.
- Audit : `analysis_run.deleted` tracé pour TOUS les acteurs ayant le droit
  (propriétaire, grant `sessions:write`, membre d'équipe via grant
  d'équipe, superutilisateur).

**Séquence recommandée pour supprimer une séance analysée** : supprimer chaque
run (`DELETE /api/v1/analytics/{run_id}/`), puis la séance (`DELETE
/api/v1/sessions/{id}/`) — la séance n'est pas supprimable tant qu'elle porte un
run (409 `has_analysis_runs`, doc 16).

## Tests

Nouveau fichier `apps/analytics/tests/test_api_run_delete.py` (9 tests) :

- `TestPermissions` — refus anonyme (401), run inexistant (404), absence de
  grant (404 — existence non révélée), séance non lisible même avec grant
  d'écriture (404), coach avec grant `analytics:read` seul (403), grant
  `analytics:read` + `sessions:read` sans `sessions:write` (403) ;
- `TestOwnerAndSuperuser` — suppression du propriétaire (204 : lignes run /
  résultats / fichiers traités supprimées, fichier disque nettoyé, répertoire
  du run retiré, traçage `analysis_run.deleted` avec acteur, cible et sportif),
  suppression du superutilisateur, suppression d'un run **épinglé** ;
- `TestReadOnlyGrantKeepsCleanState` — un 403 laisse le run intact et n'écrit
  aucun événement d'audit.

Le schéma est vérifié par `make schema-check` : l'opération
`analytics_run_destroy` figure désormais sur `/api/v1/analytics/{id}/`.

## À savoir côté frontend

- Relancer `make api-client` (depuis `frontend/`) : le client généré gagne
  l'opération `analyticsRunDestroy` (`DELETE /api/v1/analytics/{id}/`, 204 sans
  corps).
- Pour supprimer une séance analysée : lister les runs
  (`GET /api/v1/sessions/{id}/analytics/runs/`, tableau simple de runs), les
  supprimer un par un (`DELETE /api/v1/analytics/{run_id}/`), puis supprimer la
  séance. Toute erreur 4xx sur une étape est journalisée, pas bloquante pour le
  lot.
- Le nettoyage E2E F17 (`e2e/imports-f17.spec.ts`) suit cette séquence : runs
  d'abord, puis séance.
