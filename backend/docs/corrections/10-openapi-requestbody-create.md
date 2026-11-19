# 10 — `requestBody` manquants / faux sur les POST de création

## Problème constaté

Le client frontend généré depuis `backend/openapi.yaml` (`openapi-typescript`)
ne disposait pas du vrai contrat de requête pour les cinq opérations de
création des endpoints listes :

- `POST /api/v1/sessions/` (opération `sessions_create`) et
  `POST /api/v1/setups/` (opération `setups_create`) étaient émises **sans
  `requestBody`** (`requestBody?: never` côté client généré) : leur
  `serializer_class` (`SessionListSerializer`, `SensorSetupSerializer`) est
  entièrement read-only, drf-spectacular inférait un schéma de requête vide et
  omettait le `requestBody` (même cause que la correction 09, point 1) ;
- `POST /api/v1/devices/` (`devices_create`), `POST /api/v1/exercises/`
  (`exercises_create`) et `POST /api/v1/workouts/` (`workouts_create`) étaient
  émises avec un `requestBody` **au mauvais schéma** : inféré depuis le
  `serializer_class` (sérialiseur de LECTURE) au lieu du sérialiseur de
  création réellement utilisé dans la vue —
  - `devices_create` → `DeviceRequest` (`name?`, `firmware_version?`,
    `calibration_defaults?`) : les champs requis `device_model` et
    `serial_number` y étaient absents ;
  - `exercises_create` → `ExerciseRequest` : exposait `is_archived` (pas un
    champ d'entrée à la création) et omettait `muscles` ;
  - `workouts_create` → `WorkoutRequest` (`name`, `notes?`) : le champ
    optionnel `athlete` y était absent.

Cause commune aux cinq cas : les vues (`DeviceListView`, `ExerciseListView`,
`WorkoutListView`, `SessionListView`, `SetupListView`) surchargent `create()`
avec un sérialiseur explicite, mais drf-spectacular inspecte la méthode HTTP
(`getattr(view, method.lower())` → `post`, cf.
`drf_spectacular/generators.py::create_view`) et non l'override `create` des
vues génériques DRF (même mécanisme que la correction 09, point 2) — il ne
voit donc jamais le sérialiseur de création et retombe sur l'inférence depuis
`serializer_class`.

## Correction

Même pattern que la correction 09 : les overrides `create()` des cinq vues de
liste sont renommés `post()` (le corps est identique ; DRF dispatche POST →
`post`) et portent désormais le décorateur posé sur la méthode HTTP réellement
inspectée :

- `@extend_schema(request=serializers.CreateDeviceSerializer)` sur
  `DeviceListView.post` (`apps/devices/views.py`) ;
- `@extend_schema(request=serializers.CreateExerciseSerializer)` sur
  `ExerciseListView.post` (`apps/exercises/views.py`) ;
- `@extend_schema(request=serializers.CreateWorkoutSerializer)` sur
  `WorkoutListView.post` (`apps/workouts/views.py`) ;
- `@extend_schema(request=serializers.SessionCreateSerializer)` sur
  `SessionListView.post` (`apps/sessions/views.py`) ;
- `@extend_schema(request=serializers.CreateSetupSerializer)` sur
  `SetupListView.post` (`apps/setups/views.py`).

Les `operationId` sont inchangés (`devices_create`, `exercises_create`,
`workouts_create`, `sessions_create`, `setups_create`) : ils sont dérivés de la
méthode HTTP via `method_mapping`, pas du nom de la fonction Python — aucun
impact sur le client généré existant.

Effet collatéral corrigé dans la foulée : l'exposition de
`CreateExerciseRequest` (champ `muscles[]` → `ExerciseMuscleInputSerializer`)
mettait en collision l'ensemble de choix du champ `role` avec celui du modèle
`ExerciseMuscle`, et drf-spectacular retombait sur un nom haché
(`Role682Enum`) au lieu du nom stable `ExerciseMuscleRoleEnum`. Conformément à
la convention du projet (commentaire de `SPECTACULAR_SETTINGS`), une entrée a
été ajoutée à `ENUM_NAME_OVERRIDES` :
`"ExerciseMuscleRoleEnum": "apps.exercises.models.ExerciseMuscle.Role"`
(`config/settings/base.py`).

Fichiers touchés : `apps/devices/views.py`, `apps/exercises/views.py`,
`apps/workouts/views.py`, `apps/sessions/views.py`, `apps/setups/views.py`,
`config/settings/base.py`, `backend/tests/test_openapi_request_bodies.py`
(nouveau) + régénération de `openapi.yaml`.

## Contrat API

- `POST /api/v1/devices/` → `requestBody` = `CreateDeviceRequest`
  (`device_model` requis, `serial_number` requis, `name?`,
  `firmware_version?`, `calibration_defaults?`) ;
- `POST /api/v1/exercises/` → `requestBody` = `CreateExerciseRequest`
  (`name` requis, `description?`, `movement_type?`, `default_parameters?`,
  `muscles[]?` de `{muscle, role}`) ;
- `POST /api/v1/workouts/` → `requestBody` = `CreateWorkoutRequest`
  (`name` requis, `athlete?` (uuid ou null), `notes?`) ;
- `POST /api/v1/sessions/` → `requestBody` = `SessionCreateRequest`
  (`athlete` requis, `session_type` requis, `setup?`, `calibration_type?`,
  `exercise?`, `workout?`, `source?`, `protocol_version?`, `notes?`,
  `acquisition_config?`, `channels[]?`) ;
- `POST /api/v1/setups/` → `requestBody` = `CreateSetupRequest`
  (`name` requis, `athlete` requis, `notes?`).

## Tests

Les tests existants de création (suites `apps/<app>/tests/`) continuent de
couvrir ces endpoints via HTTP (le renommage `create` → `post` est transparent
pour DRF). Un test de régression du schéma a été ajouté :
`backend/tests/test_openapi_request_bodies.py` génère le schéma en mémoire et
vérifie que chacune des cinq opérations référence bien le composant de requête
attendu (échoue si un `requestBody` disparaît ou pointe à nouveau vers le
sérialiseur de lecture). La dérive du fichier committé est assurée par
`make schema-check`.

## À savoir côté frontend

- Relancer `make api-client` : les types `CreateDeviceRequest`,
  `CreateExerciseRequest`, `CreateWorkoutRequest`, `SessionCreateRequest` et
  `CreateSetupRequest` deviennent consommables sur les cinq POST de création.
- Attention au changement de contrat pour `devices` / `exercises` /
  `workouts` : le type de requête change (précédemment `DeviceRequest`,
  `ExerciseRequest`, `WorkoutRequest` — schémas de lecture incomplets). En
  particulier, `device_model` et `serial_number` sont désormais correctement
  marqués requis sur la création d'un capteur.
