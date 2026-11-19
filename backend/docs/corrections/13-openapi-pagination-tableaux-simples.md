# 13 — Tableaux simples faussement paginés dans le schéma OpenAPI

## Problème constaté

Le client frontend généré depuis `backend/openapi.yaml` (`openapi-typescript`)
décrivait comme **objets paginés** `{count, next, previous, results}` (avec les
paramètres de requête `page` / `page_size`) des opérations dont la réponse
réelle est un **tableau simple** :

- `PUT /api/v1/workouts/{id}/exercises/` (opération `workouts_exercises_replace`) ;
- `GET/PUT /api/v1/sessions/{id}/channels/` (`sessions_channels_list` /
  `sessions_channels_replace`) ;
- `GET/PUT /api/v1/sessions/{id}/devices/` (`sessions_devices_list` /
  `sessions_devices_replace`) ;
- `GET/PUT /api/v1/setups/{id}/channels/` (`setups_channels_list` /
  `setups_channels_replace`).

Le schéma committé référençait ainsi des composants inexistants au runtime
(`PaginatedWorkoutExerciseList`, `PaginatedSessionChannelList`,
`PaginatedSessionDeviceList`, `PaginatedSetupChannelList`) et exposait des
paramètres `page` / `page_size` inopérants.

## Correction

Cause : ces quatre vues sont des `GenericAPIView` qui renvoient directement
`Response(sérialiseur(many=True))` — elles n'appellent **jamais**
`paginate_queryset`. Mais drf-spectacular infère la pagination via
`_get_paginator()` en lisant `view.pagination_class`, et celle-ci étant absente
de la classe, il retombe sur le défaut global des settings
(`DEFAULT_PAGINATION_CLASS = core.pagination.DefaultPagination`) : le schéma
décrivait donc une pagination que le code ne met jamais en œuvre.

La correction consiste à désactiver explicitement la pagination sur les vues
concernées — `pagination_class = None` posé sur :

- `WorkoutExercisesReplaceView` (`apps/workouts/views.py`) ;
- `SessionChannelListUpdateView` et `SessionDeviceListUpdateView`
  (`apps/sessions/views.py`) ;
- `SetupChannelsView` (`apps/setups/views.py`).

AVANT d'appliquer, chaque vue a été vérifiée : les méthodes `get` / `put`
renvoient toutes `Response(output.data)` où `output` est un sérialiseur
instantié en `many=True`, sans aucun appel à `paginate_queryset` ni à
`list()` des vues génériques — la suppression de l'héritage de pagination ne
change AUCUN comportement runtime, elle corrige uniquement le schéma.

Aucune autre opération du schéma n'est concernée : les seules opérations
portant `page` / `page_size` après régénération sont de vraies listes paginées
(`ListAPIView` / `ListCreateAPIView`, qui appellent bien `paginate_queryset`).

Fichiers touchés : `apps/workouts/views.py`, `apps/sessions/views.py`,
`apps/setups/views.py` (+ tests, + régénération de `openapi.yaml`).

## Contrat API

Le contrat runtime est inchangé (tableau simple) ; le schéma s'aligne dessus :

- les réponses `200` des six opérations ci-dessus sont désormais des
  **tableaux** (`type: array`, items = `WorkoutExercise` /
  `SessionChannel` / `SessionDevice` / `SetupChannel`) et non plus des objets
  paginés ;
- les paramètres de requête `page` / `page_size` disparaissent de ces six
  opérations.

## Tests

Comportement runtime inchangé, mais le contrat « tableau simple » est verrouillé
par un test dédié par endpoint (réponse bien un `list`, jamais une enveloppe
paginée) :

- `apps/workouts/tests/test_workout_exercises_replace.py`
  (`test_response_is_plain_array_not_paginated`) ;
- `apps/sessions/tests/test_api_channels_devices.py`
  (`test_channels_are_plain_array_not_paginated`,
  `test_devices_are_plain_array_not_paginated`) ;
- `apps/setups/tests/test_api_permissions.py`
  (`test_channels_are_plain_array_not_paginated`).

La vérification du schéma est assurée par `make schema-check` (la dérive échoue
la suite) : les six opérations émettent désormais des tableaux et ne portent
plus de paramètres de pagination.

## À savoir côté frontend

- Relancer `make api-client` : les types de ces six opérations changent —
  plus d'objets paginés, mais des tableaux bruts (ex.
  `PaginatedSetupChannelList` → `SetupChannel[]`) ; les paramètres `page` /
  `page_size` disparaissent de leurs signatures.
- **`setupApi.replaceChannels`** lit actuellement `page.results` : après
  régénération la réponse est un **tableau simple** — adaptation downstream
  nécessaire côté frontend (consommer le tableau directement, sans `.results`).
- Même adaptation pour les appels équivalents des canaux/appareils de séance
  (`GET/PUT .../sessions/{id}/channels|devices/`) et du remplacement des
  exercices d'un plan (`PUT .../workouts/{id}/exercises/`), si le frontend y lit
  aussi une enveloppe paginée.
