# 20 — Contrat OpenAPI : muscles d'exercice, corps des annotations, filtres des calibrations

Trois écarts rapportés par le frontend (le client est généré depuis
`openapi.yaml`) : un crash runtime sur la forme des muscles, deux corps de
requête absents du schéma et trois filtres inaccessibles.

## 1 — Sérialisation des muscles d'exercice (crash frontend)

### Problème constaté

`GET /api/v1/exercises/` (liste) et `GET /api/v1/exercises/{id}/` (détail)
renvoyaient en runtime `muscles: [{"id": "..."}]`, alors que le schéma déclare
`Exercise.muscles` = array de `ExerciseMuscle` (`{id, muscle, role}`, tous
required). Le frontend crashait sur `entry.muscle.name` (ExercisesPanel) et
`entry.muscle.id` / `entry.role` (ExerciseFormDialog).

Cause : le champ `muscles` de `ExerciseSerializer` sourçait le M2M brut
`exercise.muscles`, qui résout en objets `Muscle`. Sérialisés avec
`ExerciseMuscleSerializer`, les attributs manquants (`muscle`, `role`) sont
sautés par DRF sur des champs read-only non requis — il ne restait que `{id}`.

### Correction

- `apps/exercises/serializers.py` : le champ sourcit la table intermédiaire —
  `muscles = ExerciseMuscleSerializer(source="muscle_links", many=True,
  read_only=True)`. La forme de sortie est `{id, muscle: <Muscle>, role}`,
  identique au composant `ExerciseMuscle` déjà déclaré : **le schéma ne change
  pas**, c'est le runtime qui se met en conformité.
- `apps/exercises/views.py` : `ExerciseDetailView.get_object` prefetche
  `muscle_links__muscle__muscle_group` (même pattern que la liste) — pas de N+1
  en détail.

Tests de régression (`apps/exercises/tests/test_exercise_muscles_shape.py`) :
sur liste ET détail, chaque entrée est exactement `{id, muscle, role}` avec un
muscle imbriqué complet et un rôle valide ; le rôle renvoyé correspond au lien
stocké ; un exercice sans lien renvoie `[]`.

## 2 — Corps d'annotation absents du contrat

### Problème constaté

`POST /api/v1/sessions/{id}/annotations/` et
`PATCH /api/v1/sessions/{id}/annotations/{aid}/` n'émettaient aucun
`requestBody` dans le schéma → `requestBody?: never` côté client généré (casts
justifiés en attendant dans `sessionApi.ts`).

Cause : drf-spectacular 0.30 inspecte la méthode HTTP (`getattr(view, 'post')`
/ `'patch'`) — vérifié empiriquement sur cette version. Les vues portaient la
logique dans `create` / `partial_update` sans décorateur : le fallback retombait
sur `serializer_class` = `AnnotationSerializer` (100 % read-only) → pas de corps.

### Correction

`apps/sessions/views.py` : la logique est portée par les méthodes HTTP avec le
décorateur — même convention que `SessionListView.post` /
`ExerciseListView.post` (le commentaire de convention est repris sur les deux
vues) :

- `SessionAnnotationListView.post` décoré
  `@extend_schema(request=serializers.AnnotationCreateSerializer)` ;
- `SessionAnnotationDetailView.patch` décoré
  `@extend_schema(request=serializers.AnnotationUpdateSerializer)`.

Le comportement runtime est strictement inchangé (mêmes sérialiseurs, mêmes
services). Tests de régression ajoutés à `tests/test_openapi_request_bodies.py`
: les deux opérations référencent bien `AnnotationCreateRequest` et
`PatchedAnnotationUpdateRequest` (préfixe `Patched` + champs optionnels sur un
PATCH — même convention que les corrections 10/11).

## 3 — Filtres de la liste des calibrations absents du contrat

### Problème constaté

`GET /api/v1/athletes/{athlete_pk}/calibrations/` accepte en runtime les filtres
optionnels `setup`, `type`, `applicable` (lus via
`AthleteCalibrationsQuerySerializer` dans `get_queryset`), mais le schéma ne
portait que `[athlete_pk, page, page_size]` → inaccessibles avec le client
généré.

### Correction

`apps/setups/views.py` : override `get` décoré
`@extend_schema(parameters=[...])` sur `AthleteCalibrationsView` (pattern
`SetupCompareView`) déclarant les trois filtres — le runtime est inchangé.

Décisions :

- **`type` porté par `enum`** (`OpenApiTypes.STR` + `enum=["mvc",
  "rest_baseline"]`, valeurs issues de `Calibration.Type.choices`) : un champ
  DRF en type d'`OpenApiParameter` n'est PAS supporté par drf-spectacular 0.30
  (vérifié empiriquement — warning « unsupported type for parameter » et
  paramètre absent). Les choices restent synchronisés avec le modèle.
- **`applicable` = `OpenApiTypes.BOOL`** (le membre de l'enum s'appelle `BOOL`,
  pas `BOOLEAN`).

Tests de régression (`tests/test_openapi_calibration_filters.py`) : les six
paramètres sont présents (`athlete_pk`, `page`, `page_size` conservés + les
trois filtres), types et optionnalité corrects, choices de `type` émis.

## Fichiers touchés

- `apps/exercises/serializers.py`, `apps/exercises/views.py`
  (+ `apps/exercises/tests/test_exercise_muscles_shape.py`) ;
- `apps/sessions/views.py` (+ `tests/test_openapi_request_bodies.py`) ;
- `apps/setups/views.py` (+ `tests/test_openapi_calibration_filters.py`) ;
- `openapi.yaml` régénéré (`make schema`).

## Contrat API (ce que le frontend peut désormais s'attendre)

1. `muscles` d'un exercice (liste, détail, réponses POST/PATCH) : toujours
   `{id, muscle: {id, code, name, latin_name, muscle_group: {...}, region,
   side_relevant}, role}` — la forme était déjà déclarée, elle est maintenant
   respectée à l'exécution.
2. `POST /sessions/{id}/annotations/` : corps requis
   `{kind, offset_ms, text?, metadata?}` → composant `AnnotationCreateRequest`.
3. `PATCH /sessions/{id}/annotations/{aid}/` : corps optionnel
   `{kind?, offset_ms?, text?, metadata?}` → composant
   `PatchedAnnotationUpdateRequest`.
4. `GET /athletes/{athlete_pk}/calibrations/` : paramètres de requête
   optionnels `setup` (uuid), `type` (`mvc` | `rest_baseline`), `applicable`
   (booléen — absent = pas de filtre).
