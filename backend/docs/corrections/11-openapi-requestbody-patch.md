# 11 — `requestBody` manquants / faux sur les PATCH de mise à jour partielle

## Problème constaté

Même famille de défaut que la correction 10, côté détail : le client frontend
généré depuis `backend/openapi.yaml` ne disposait pas du vrai contrat de
requête pour plusieurs opérations `PATCH`. État des lieux vérifié dans le
schéma committé AVANT correction :

| Opération | État avant | Sérialiseur réellement utilisé par la vue |
|---|---|---|
| `devices_partial_update` (`PATCH /api/v1/devices/{id}/`) | **déjà présent** et correct (`PatchedDeviceRequest`) | `self.get_serializer(instance, data=..., partial=True)` sur le `serializer_class` (`DeviceSerializer`) |
| `exercises_partial_update` (`PATCH /api/v1/exercises/{id}/`) | **absent** (aucun `requestBody`) | `UpdateExerciseSerializer` explicite |
| `workouts_partial_update` (`PATCH /api/v1/workouts/{id}/`) | **mauvais schéma** : `PatchedWorkoutRequest` (`name?`, `notes?`), inféré depuis le `serializer_class` — le champ `athlete` (détachable via `null`) y était absent | `UpdateWorkoutSerializer` explicite |
| `sessions_partial_update` (`PATCH /api/v1/sessions/{id}/`) | **absent** (aucun `requestBody`) | `SessionUpdateSerializer` explicite |
| `setups_partial_update` (`PATCH /api/v1/setups/{id}/`) | **absent** (aucun `requestBody`) | `UpdateSetupSerializer` explicite |

Cause des trois cas « absent » et du cas « mauvais schéma » : les vues
détail surchargent `partial_update()` avec un sérialiseur explicite, mais
drf-spectacular inspecte la méthode HTTP (`getattr(view, method.lower())` →
`patch`, cf. `drf_spectacular/generators.py::create_view`) et non l'override
`partial_update` des vues génériques DRF (même mécanisme que les corrections
09 et 10) — il ne voit donc jamais le sérialiseur de mise à jour et retombe
sur l'inférence depuis `serializer_class`.

Le cas `devices_partial_update` est correct sans intervention : la vue n'utilise
pas de sérialiseur explicite mais bien `self.get_serializer(..., partial=True)`
sur le `serializer_class`, exactement ce que drf-spectacular infère pour un
PATCH — l'inférence et le comportement réel coïncident.

## Correction

Même pattern que les corrections 09/10 : les overrides `partial_update()` sont
renommés `patch()` (le corps est identique ; DRF dispatche PATCH → `patch`) et
portent le décorateur posé sur la méthode HTTP réellement inspectée — uniquement
là où c'est nécessaire :

- `@extend_schema(request=serializers.UpdateExerciseSerializer)` sur
  `ExerciseDetailView.patch` (`apps/exercises/views.py`) ;
- `@extend_schema(request=serializers.UpdateWorkoutSerializer)` sur
  `WorkoutDetailView.patch` (`apps/workouts/views.py`) ;
- `@extend_schema(request=serializers.SessionUpdateSerializer)` sur
  `SessionDetailView.patch` (`apps/sessions/views.py`) ;
- `@extend_schema(request=serializers.UpdateSetupSerializer)` sur
  `SetupDetailView.patch` (`apps/setups/views.py`).

`DeviceDetailView.partial_update` est laissé tel quel (schéma déjà correct —
voir tableau ci-dessus).

Les `operationId` sont inchangés : dérivés de la méthode HTTP via
`method_mapping`, pas du nom de la fonction Python. drf-spectacular préfixe le
composant de requête d'un PATCH décoré de `Patched` (sémantique partielle —
tous les champs optionnels) et retire automatiquement des composants les
anciens schémas orphelins (`PatchedWorkoutRequest`, `PatchedExerciseRequest`).

Fichiers touchés : `apps/exercises/views.py`, `apps/workouts/views.py`,
`apps/sessions/views.py`, `apps/setups/views.py`,
`backend/tests/test_openapi_request_bodies.py` (étendu) + régénération de
`openapi.yaml`.

## Contrat API

- `PATCH /api/v1/devices/{id}/` → `requestBody` = `PatchedDeviceRequest`
  (`name?`, `firmware_version?`, `calibration_defaults?`) — **déjà présent**,
  inchangé ;
- `PATCH /api/v1/exercises/{id}/` → `requestBody` =
  `PatchedUpdateExerciseRequest` (`name?`, `description?`, `movement_type?`,
  `default_parameters?`, `is_archived?`, `muscles[]?`) — **ajouté** ;
- `PATCH /api/v1/workouts/{id}/` → `requestBody` =
  `PatchedUpdateWorkoutRequest` (`name?`, `athlete?` (uuid ou null),
  `notes?`) — **schéma corrigé** (remplace `PatchedWorkoutRequest`) ;
- `PATCH /api/v1/sessions/{id}/` → `requestBody` =
  `PatchedSessionUpdateRequest` (`notes?`, `acquisition_config?`) — **ajouté** ;
- `PATCH /api/v1/setups/{id}/` → `requestBody` =
  `PatchedUpdateSetupRequest` (`name?`, `notes?`) — **ajouté**.

## Tests

Les tests existants de mise à jour partielle (suites `apps/<app>/tests/`)
continuent de couvrir ces endpoints via HTTP (le renommage `partial_update` →
`patch` est transparent pour DRF). Le test de régression du schéma
(`backend/tests/test_openapi_request_bodies.py`, introduit par la correction
10) a été étendu : il vérifie que chacune des cinq opérations PATCH référence
le bon composant de requête — y compris `devices_partial_update` →
`PatchedDeviceRequest`, pour figer le cas « déjà présent ». La dérive du
fichier committé est assurée par `make schema-check`.

## À savoir côté frontend

- Relancer `make api-client` : les types `PatchedUpdateExerciseRequest`,
  `PatchedUpdateWorkoutRequest`, `PatchedSessionUpdateRequest` et
  `PatchedUpdateSetupRequest` deviennent consommables sur les PATCH de détail.
- `PATCH /workouts/{id}/` : le type de requête change (`PatchedWorkoutRequest`
  → `PatchedUpdateWorkoutRequest`) ; le champ `athlete` (nullable) est
  désormais documenté — c'est le seul moyen de détacher un plan de son sportif.
- Constat hors périmètre de cette correction : d'autres overrides
  `partial_update()` avec sérialiseur explicite subsistent ailleurs, dont
  `SessionAnnotationDetailView` (`PATCH /sessions/{id}/annotations/{aid}/`,
  opération `sessions_annotations_partial_update`) qui émet aussi sans
  `requestBody`. À traiter dans une correction ultérieure si le frontend en a
  besoin.
