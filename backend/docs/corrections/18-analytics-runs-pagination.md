# 18 — Liste des runs d'analyse faussement paginée dans le schéma OpenAPI

## Problème constaté

Le client frontend généré depuis `backend/openapi.yaml` (`openapi-typescript`)
décrivait comme **objet paginé** `{count, next, previous, results}` (avec les
paramètres de requête `page` / `page_size`) l'opération
`GET /api/v1/sessions/{id}/analytics/runs/`
(opération `sessions_analytics_runs_list`) : le schéma référençait un composant
`PaginatedAnalysisRunList` inexistant au runtime.

La réponse réelle de la vue est un **tableau simple** :
`SessionAnalyticsRunsView` est une `GenericAPIView` qui renvoie directement
`Response(sérialiseur(many=True))` sans jamais appeler `paginate_queryset`.

Conséquence côté frontend : le code généré attendait une enveloppe paginée
(`.results`) là où l'API renvoyait un tableau — et, plus grave, la dernière
régénération du client datait d'avant le commit de la feature 09, si bien que
les opérations analytics étaient absentes du client tout court.

## Correction

Cause : `SessionAnalyticsRunsView` ne posait pas `pagination_class`, donc
drf-spectacular inférait la pagination via `_get_paginator()` en lisant le
défaut global des settings (`DEFAULT_PAGINATION_CLASS =
core.pagination.DefaultPagination`) et documentait une pagination que le code
ne met jamais en œuvre (même motif que la correction 13).

La correction consiste à désactiver explicitement la pagination sur la vue —
`pagination_class = None` posé sur `SessionAnalyticsRunsView`
(`apps/analytics/views.py`). AVANT d'appliquer, la méthode `get` a été vérifiée :
elle renvoie `Response(output.data)` où `output` est un sérialiseur instantié en
`many=True`, sans aucun appel à `paginate_queryset` — la suppression de
l'héritage de pagination ne change AUCUN comportement runtime, elle corrige
uniquement le schéma.

Puis régénération du contrat et du client :

- `uv run python manage.py spectacular --file openapi.yaml --validate`
  (réponse 200 de `sessions_analytics_runs_list` désormais un tableau, plus
  de paramètres `page` / `page_size`, composant `PaginatedAnalysisRunList`
  supprimé) ;
- `make api-client` dans `frontend/` : le client typé intègre enfin les
  opérations analytics (`sessions_analytics_latest`,
  `sessions_analytics_runs_list`, `sessions_analytics_runs_create`,
  `sessions_signals_decimated`, `analytics_run_detail`).

Fichiers touchés : `apps/analytics/views.py` (+ test), `openapi.yaml`,
`frontend/src/api/schema.d.ts`.

## Contrat API

Le contrat runtime est inchangé (tableau simple) ; le schéma s'aligne dessus :

- la réponse `200` de `sessions_analytics_runs_list` est désormais un
  **tableau** (`type: array`, items = `AnalysisRun`) et non plus un objet
  paginé ;
- les paramètres de requête `page` / `page_size` disparaissent de cette
  opération.

## Tests

Comportement runtime inchangé, mais le contrat « tableau simple » est verrouillé
par un test dédié (réponse bien un `list`, jamais une enveloppe paginée) :

- `apps/analytics/tests/test_runs.py`
  (`test_runs_are_plain_array_not_paginated`).

La vérification du schéma est assurée par `make schema-check` (la dérive échoue
la suite) : l'opération émet désormais un tableau et ne porte plus de
paramètres de pagination.

## À savoir côté frontend

- Relancer `make api-client` après toute régénération de `openapi.yaml` —
  c'est fait dans ce commit, le client est à jour (les opérations analytics
  y figurent désormais).
- Consommer la liste des runs comme un **tableau simple** : plus d'enveloppe
  paginée, donc pas de `.results`.
