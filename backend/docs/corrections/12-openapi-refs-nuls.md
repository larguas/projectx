# 12 — Références nullable absentes du schéma OpenAPI

## Problème constaté

Le client frontend généré depuis `backend/openapi.yaml` (`openapi-typescript`)
typait plusieurs références comme **non nulles**, alors que l'API renvoie bien
`null` à l'exécution : les valeurs null cassaient le client généré (type
incompatible au runtime).

Six FK `null=True` des modèles étaient concernées, toutes exposées en lecture
via des sérialiseurs de référence compacts ou des champs read-only :

| Champ du modèle | Sérialiseur d'exposition | Composant OpenAPI |
|---|---|---|
| `Session.setup` | `SessionListSerializer` / `SessionDetailSerializer` (`apps/sessions/serializers.py`) | `SessionList`, `SessionDetail` |
| `Session.exercise` | idem | idem |
| `Session.workout` | idem | idem |
| `Workout.athlete` | `WorkoutSerializer` (`apps/workouts/serializers.py`) | `Workout` |
| `SensorSetup.parent` | `SensorSetupSerializer` (`apps/setups/serializers.py`) | `SensorSetup` |
| `SetupChannel.device` | `SetupChannelSerializer` (`apps/setups/serializers.py`) | `SetupChannel` |

Ces champs apparaissaient dans le yaml comme des `$ref` non nullable (et
`parent` comme `type: string, format: uuid` sans `nullable`), donc typés côté
client comme des objets/pk toujours définis — alors qu'une séance créée sans
setup/exercice/plan, un plan sans sportif, la première version d'un setup ou un
canal déclaré sans capteur précis renvoient `null`.

## Correction

Le comportement runtime de DRF était déjà correct (une valeur FK nulle est
émise `null` dans la réponse) : seul le schéma était faux. La correction porte
donc uniquement sur la déclaration des champs côté sérialiseurs, en ajoutant
`allow_null=True` au champ déclaré — c'est l'attribut que drf-spectacular
considère pour émettre `nullable: true` (`drf_spectacular/openapi.py`,
`_get_serializer_field_meta`). Mécanisme par cas :

- références compactes (sérialiseurs de référence `ModelSerializer` déclarés en
  champ) : `allow_null=True` sur le champ déclaré —
  - `WorkoutSerializer.athlete = AthleteReferenceSerializer(read_only=True, allow_null=True)` ;
  - `SessionListSerializer.setup` / `.exercise` / `.workout` (hérités par
    `SessionDetailSerializer`) : `…ReferenceSerializer(read_only=True, allow_null=True)` ;
  - `SetupChannelSerializer.device = DeviceReferenceSerializer(read_only=True, allow_null=True)`.
- pk read-only : `SensorSetupSerializer.parent = serializers.PrimaryKeyRelatedField(read_only=True, allow_null=True)`.

La nullabilité est portée sur le **champ d'exposition** (et non sur la classe de
référence elle-même) : les mêmes sérialiseurs de référence servent aussi des FK
non nulles ailleurs (ex. `SessionList.athlete`, `SetupChannel.muscle`) et ils
restent non nullable. Le pattern existant `SuggestedSetupSerializer`
(`SessionsSetupReferenceSerializer(allow_null=True)` — doc du champ : « ou
``null`` si le sportif n'a pas encore de séance ») confirme que c'est le
mécanisme retenu dans le projet.

Aucun changement de comportement API : les champs étaient déjà read-only et DRF
émettait déjà `null` ; seul le schéma change. Fichiers touchés :
`apps/sessions/serializers.py`, `apps/workouts/serializers.py`,
`apps/setups/serializers.py` (+ régénération de `openapi.yaml`).

## Contrat API

- `SessionList.setup`, `SessionList.exercise`, `SessionList.workout` (idem sur
  `SessionDetail`) : `nullable: true` ;
- `Workout.athlete` : `nullable: true` ;
- `SensorSetup.parent` : `type: string, format: uuid`, `nullable: true` ;
- `SetupChannel.device` : `nullable: true`.

Les clés restent **toujours présentes** dans les réponses (elles demeurent dans
les listes `required` du schéma, comme déjà le cas pour les autres champs
nullables tels que `started_at`) : la nullabilité porte sur la VALEUR, pas sur
la présence de la clé. Aucune autre référence n'a été modifiée.

## Tests

Nouvelle suite `backend/tests/test_openapi_nullable_refs.py` : elle génère le
schéma en direct (`drf_spectacular.generators.SchemaGenerator`) et vérifie que
les 6 champs sont émis `nullable: true` (9 instanciations composantes, les
références de session apparaissant dans `SessionList` ET `SessionDetail`). La
suite verrouille aussi le périmètre : cinq références non nulles
(`SessionList.athlete`, `SessionDetail.athlete`, `SensorSetup.athlete`,
`SetupChannel.muscle`, `WorkoutExercise.exercise`) doivent rester sans
`nullable`. La dérive sur le fichier committé est par ailleurs couverte par
`make schema-check` (la suite échoue si `openapi.yaml` diverge du schéma
généré).

## À savoir côté frontend

- Relancer `make api-client` : les types des 6 champs deviennent `| null`
  (`SessionsSetupReference | null`, `SessionsExerciseReference | null`,
  `SessionsWorkoutReference | null`, `AthleteReference | null` sur
  `Workout.athlete`, uuid nullable sur `SensorSetup.parent`,
  `DeviceReference | null` sur `SetupChannel.device`). Les branchements qui
  consommaient ces références doivent gérer le cas `null` (séance sans setup ni
  exercice ni plan, plan détaché de son sportif, première version d'un setup,
  canal sans capteur précis).
