# Feature 05 — Exercices et entraînements

## Objectif
Bibliothèque d'exercices et notion d'entraînement (workout) regroupant des séances.

## Périmètre
- Exercices (globaux + personnalisés), groupes musculaires.
- Workouts : plan d'entraînement composé d'exercices.

## Hors périmètre
Séances d'acquisition (feature 06), analyses.

## Modèles
- `exercises.MuscleGroup` : `code` (unique), `name`, `body_region`.
- `exercises.Exercise` : `name`, `description`, `muscle_groups` (M2M avec rôle primaire/secondaire via table intermédiaire), `movement_type`, `default_parameters` (JSON : reps cibles, tempo...), `is_global` (bool), `created_by` (nullable), `is_archived`.
- `workouts.Workout` : `name`, `owner`, `athlete` (nullable : plan pour un sportif), `notes`.
- `workouts.WorkoutExercise` : `workout`, `exercise`, `order`, `target_sets`, `target_reps` (nullable), `target_seconds` (nullable), `target_weight` (nullable, kg), `rest_seconds` (nullable), `parameters` (JSON).

## Endpoints
- `GET /api/v1/muscle-groups/`
- `GET/POST /api/v1/exercises/` (filtres `body_part`/`equipment`/`category`), `GET /api/v1/exercises/facets/`, `GET/PATCH/DELETE /api/v1/exercises/{id}/`
- `GET/POST /api/v1/workouts/`, `GET/PATCH/DELETE /api/v1/workouts/{id}/`
- `PUT /api/v1/workouts/{id}/exercises/` (remplacement de la liste ordonnée)

## Tâches
- [x] Apps `exercises` et `workouts`.
- [x] Exercices globaux : lecture pour tous, écriture réservée au staff. Exercices personnalisés : propriétaire seulement.
- [x] Seed : groupes musculaires et ~15 exercices courants (migration de données ou commande `seed_exercises`).
- [x] Filtres : groupe musculaire, recherche texte, global/personnel.
- [x] Workouts liés à un sportif : respecter `core.access` (scope `sessions:read`/écriture selon besoin, à documenter).
- [x] Validation de l'ordre dans `WorkoutExercise`.

## Tests
- Visibilité global/personnel, droits d'écriture, filtres, remplacement ordonné d'un workout, accès coach.

## Ajouts (revue de roadmap) : niveau « muscle »

Les groupes musculaires sont trop grossiers pour le placement des capteurs et l'analyse ; il faut un niveau muscle précis.

- `exercises.Muscle` : `code` (unique), `name`, `latin_name` (nullable), `muscle_group` (FK `MuscleGroup`), `region`, `side_relevant` (bool : le muscle a une version gauche/droite).
- `exercises.ExerciseMuscle` : `exercise`, `muscle`, `role` (`primary`/`secondary`/`stabilizer`).
- Endpoint : `GET /api/v1/muscles/` (filtre par groupe, recherche texte).
- [x] Modèles, migrations, admin.
- [x] Seed : ~30 muscles courants (biceps brachii, triceps brachii, vastus lateralis, vastus medialis, rectus femoris, biceps femoris, gluteus maximus, gastrocnemius, tibialis anterior, erector spinae, trapezius, deltoid, pectoralis major, latissimus dorsi, rectus abdominis...) rattachés à leurs groupes ; exercices seedés reliés à leurs muscles.
- [ ] Les features 05b (setups) et 06 (canaux de séance) référencent `Muscle`, pas `MuscleGroup`.
- Tests : filtres, rôle d'un muscle dans un exercice, intégrité des références du seed.

## Ajouts : prescription openGym (reps/poids/repos optionnels) + facettes bibliothèque

Deux extensions de la feature 05, en recopiant le modèle de prescription
d'exercices d'openGym (projet voisin du même auteur) :

1. la prescription par ligne d'entraînement devient optionnelle et complète
   (durée « hold », poids, repos) ;
2. la bibliothèque d'exercices s'accompagne de facettes + filtres de
   taxonomie pour alimenter le picker d'exercices (recherche serveur +
   filtres + pagination — le builder frontend ne pouvait pas voir les
   5 632 exercices au-delà de la première page).

### Prescription des lignes d'entraînement (`workouts.WorkoutExercise`)

Migration `0002_workoutexercise_rest_seconds_and_more` : `target_reps` passe
`null=True` (les lignes existantes gardent leurs valeurs), nouveaux champs
`target_seconds`, `target_weight`, `rest_seconds` — tous `null=True`
(non prescrit). Aucune contrainte de plage en base : les plages vivent au
sérialiseur (`WorkoutExerciseInputSerializer`) pour être visibles dans
OpenAPI.

| Champ API (`PUT /workouts/{id}/exercises/`) | Type | Obligatoire | Plages / règles | Défaut UI à l'ajout |
|---|---|---|---|---|
| `exercise` | UUID | oui | exercice visible par le demandeur | — |
| `target_sets` | int | oui | 1–10 | 3 |
| `target_reps` | int \| null | non | 1–100 ; exclusif avec `target_seconds` | 10 |
| `target_seconds` | int \| null | non | 5–3600 (mode temps, isométriques) ; exclusif avec `target_reps` | null |
| `target_weight` | decimal \| null | non | kg, 0–9999.99, 2 décimales (0 = poids du corps) | null (vide) |
| `rest_seconds` | int \| null | non | 0–3600 secondes ; `null` = défaut plateforme **90 s** | 90 |
| `parameters` | JSON | non | inchangé (tempo, notes…) | `{}` |

Règles :
- **XOR reps/temps** : `target_reps` et `target_seconds` ne peuvent pas être
  tous les deux non-nuls sur une même ligne (mode « reps » OU mode « temps »,
  comme openGym) → 400 `validation` ; les deux à `null` est autorisé (ligne
  « séries seules ») ;
- `rest_seconds = null` signifie « pas de saisie → défaut 90 s » (le frontend
  préremplit 90 à l'ajout ; la valeur stockée reste nullable) ;
- lecture (`WorkoutExercise`) : tous les champs exposés, `target_reps`
  désormais nullable ; `target_weight` est un NOMBRE JSON (ou `null`) —
  `coerce_to_string=False` évite l'émission `""`/chaîne du `DecimalField`
  DRF par défaut ;
- le service `replace_workout_exercises` persiste les nouveaux champs
  (`entry.get(...)`) ; remplacement toujours atomique et réindexé 1..N.

Provenance (standards openGym recopiés) : `docs/ROUTINES_LIBRARY.md` (sets
1–10, reps 1–100 **ou** sec 5–3600 pour un hold, rest optionnel en
secondes), `frontend/src/lib/forgotten-workout.js` (`DEFAULT_REST_SEC = 90`),
`api/coach/core/schemas.js` (`EX_SCHEMA` : `sets` requis, reps/sec/weight
optionnels).

### Recherche / facettes de la bibliothèque (`apps.exercises`)

- `GET /api/v1/exercises/` : nouveaux filtres EXACTS `body_part`,
  `equipment`, `category` (CharFields du modèle, peuplés par l'import
  catalogue) — cumulables avec la recherche texte (`?search=`) et la
  pagination existantes (inchangées) ;
- NOUVEAU `GET /api/v1/exercises/facets/` (authentifié, sans pagination) :
  `{"body_parts": [...], "equipment": [...], "categories": [...]}` — valeurs
  distinctes non vides (blank exclus), triées alphabétiquement, calculées sur
  TOUS les exercices (taxonomie partagée, pas de donnée sensible : pas de
  filtrage par visibilité). Route déclarée AVANT `<uuid:pk>/` (convention du
  fichier) ; schéma de réponse déclaré (`ExerciseFacetsSerializer`) pour
  OpenAPI. Pas d'audit (comme le reste de l'app exercises).

### Tâches

- [x] `WorkoutExercise` : `target_reps` nullable + `target_seconds`,
      `target_weight`, `rest_seconds` (migration, sans modification de données).
- [x] `WorkoutExerciseInputSerializer` : plages openGym (sets 1–10, reps
      1–100, sec 5–3600, poids 0–9999.99, repos 0–3600), XOR reps/temps en
      validation, champs optionnels nullable.
- [x] Lecture : exposition des nouveaux champs (`WorkoutExercise`), poids en
      nombre JSON.
- [x] Service `replace_workout_exercises` : persistance des nouveaux champs.
- [x] Admin : `list_display` étendu (consultation de la prescription).
- [x] Filtres exacts `body_part` / `equipment` / `category` sur la liste.
- [x] Endpoint `GET /api/v1/exercises/facets/` (+ sérialiseur OpenAPI).
- [x] Tests : XOR, plages, round-trip de lecture, poids décimal, facettes
      (shape/tri/blank/auth), filtres (exact, combinés avec la recherche).
- [x] `openapi.yaml` régénéré (`make schema`).

## Ajouts : « pyramid sets » openGym (prescription PAR série) + médias de la référence

La prescription uniforme (une valeur par ligne) ne couvre pas le réel : le
poids et le repos **varient généralement entre la première et la dernière
série**. openGym résout ça avec les « pyramid sets »
(`frontend/src/lib/pyramid.js`) : la cible de l'exercice porte des **tableaux
alignés sur les séries**, avec repli sur les valeurs uniformes. On recopie ce
modèle — deux axes :

1. **prescription par série** : `pyramid` (reps par série), `pyramid_weight`
   (kg par série), `pyramid_rest` (s par série) ;
2. **médias de la référence d'exercice** : `image_url` / `animation_url` sur
   `ExerciseReference` (miniatures des lignes de plan et du picker frontend).

### Prescription par série (`workouts.WorkoutExercise`)

Migration `0003_workoutexercise_pyramid_workoutexercise_pyramid_rest_and_more` :
trois champs JSON `null=True` — aucune contrainte en base (les règles vivent
au sérialiseur, visibles OpenAPI).

| Champ API (`PUT /workouts/{id}/exercises/`) | Type | Règles (openGym) |
|---|---|---|
| `pyramid` | liste \| null | Cibles de reps PAR série, dans l'ordre : chaque élément = entier 1–100 OU la chaîne `"max"` (`PYRAMID_MAX`, « autant que possible »). Longueur 1–10. Présente = mode reps uniquement (`target_seconds` DOIT être null, cf. `isPyramid`) ET `target_sets` DOIT valoir `len(pyramid)` (le tableau EST la liste des séries, cf. `flatFromPyramid`). |
| `pyramid_weight` | number[] \| null | Poids prévus par série (kg, 0–9999.99, 2 décimales). **0 = « pas de plan »** → repli sur `target_weight`. Longueur ≤ `target_sets` ; index absents → repli (cf. `pyramidWeightAt` : jamais de valeur inventée). |
| `pyramid_rest` | integer[] \| null | Repos prévus par série (secondes, 0–3600). **0 = « le repos de l'exercice »** → repli sur `rest_seconds` (cf. `pyramidRestFor`). Longueur ≤ `target_sets`. |

Règles validées au sérialiseur (`WorkoutExerciseInputSerializer.validate`) :
- pyramide + `target_seconds` non null → 400 (pyramide réservée au mode reps) ;
- `len(pyramid)` ≠ `target_sets` (pyramide présente) → 400 ;
- éléments hors plage, chaîne ≠ `"max"`, booléen/flottant → 400 (champ custom
  `PyramidRepsListField`, messages français) ;
- `pyramid_weight` / `pyramid_rest` plus longs que `target_sets` → 400 ;
- **« all zeros is no field at all »** (cf. `normalizePyramidWeight` /
  `normalizePyramidRest`) : liste vide ou tableau tout à zéro → stocké `null` ;
- poids par série sérialisés en NOMBRES JSON (les `Decimal` du `child` sont
  convertis en `float` — l'encodeur JSON de Django les transformerait en
  chaînes) ;
- les poids/repos par série sont **indépendants** de la pyramide (reps
  uniformes + poids variables = cas d'usage central, accepté par l'API) ;
- lecture (`WorkoutExercise`) : les 3 champs sont toujours présents (clé
  nullable) ; `pyramid` porte le schéma `anyOf` (entier 1–100 | `"max"`) via
  `@extend_schema_field` sur le champ custom — `allow_null=True` explicite
  (même piège que `target_weight` : un champ déclaré explicitement n'hérite
  pas du `null=True` du modèle).

Sémantique de repli (modèle openGym, documentée pour le frontend) : une série
*i* sans valeur propre (cellule 0/vide, ou index absent) utilise la valeur
UNIFORME de la ligne (`target_weight` / `rest_seconds`) ; si elle est elle-même
null, la valeur n'est pas prescrite.

### Médias de la référence d'exercice (`ExerciseReference`)

`image_url` + `animation_url` ajoutés à la référence compacte des lignes de
plan (mêmes `SerializerMethodField` que `ExerciseSerializer`, logique
extraite dans `ExerciseMediaURLMixin` — upload ou bibliothèque, servie sous
`/media/`). Justification : les médias de la bibliothèque partagée sont déjà
exposés à tout utilisateur authentifié par `GET /exercises/` ; la référence
compacte reste SANS description/muscles/paramètres (aucune fuite de contenu
d'exercice personnel) — seuls les médias, ajoutés pour les miniatures du
picker et des lignes de plan côté frontend.

### Tâches

- [x] `WorkoutExercise` : `pyramid`, `pyramid_weight`, `pyramid_rest`
      (migration `0003`, JSON nullable).
- [x] `PyramidRepsListField` (champ custom : validation 1–100 | `"max"`,
      schéma `anyOf` via `@extend_schema_field`).
- [x] `WorkoutExerciseInputSerializer` : règles d'interaction (mode reps,
      longueurs, « tout à zéro = null », conversion JSON des poids).
- [x] Lecture : exposition nullable des 3 champs ; `ExerciseReference` enrichie
      (`ExerciseMediaURLMixin` partagé avec `ExerciseSerializer`).
- [x] Service `replace_workout_exercises` : persistance des 3 champs.
- [x] Tests : round-trip complet (pyramide + poids/repos), `"max"`,
      normalisation (zéros/vide → null), rejets (mode temps, longueurs,
      plages, cellules > séries), forme de lecture, médias de la référence.
- [x] `openapi.yaml` régénéré (`make schema`) ; client frontend régénéré.

## Ajout : « circuits » openGym (exercices enchaînés)

Un plan se joue série par série. Un **circuit** change l'ordre de jeu : une
série d'exercices **consécutifs** s'enchaîne **tour après tour** (openGym :
`frontend/src/lib/circuit.js`, circuits / AMRAP / EMOM). On recopie le
**modèle** d'openGym : pas d'entité « circuit » séparée — le circuit vit sur
les **membres du groupe** (leur `sgCircuit`) : chaque ligne porte le MÊME
jeton `circuit` et la MÊME configuration, si bien que réordonner ou copier
des lignes préserve le circuit sans seconde structure.

Trois modes sont repris (`intervals`/Tabata ne l'est pas — c'est un préréglage
d'EMOM) :
- **circuit** : tours par stations, repos optionnel ENTRE stations (`gap`,
  0 = enchaînement sans pause — la définition même du circuit) et repos entre
  tours ;
- **emom** : une station par marque de temps (`every` secondes), pendant
  `count` minutes ;
- **amrap** : maximum de tours jusqu'au temps imparti (`cap` secondes).

### Champs circuit (`workouts.WorkoutExercise`)

Migration `0004_workoutexercise_circuit_workoutexercise_circuit_cap_and_more` :
huit champs nullable — aucune contrainte en base (les règles vivent au
sérialiseur, visibles OpenAPI). Les plages reprennent les `LIMITS`
d'openGym (`lib/circuit.js`).

| Champ API (`PUT /workouts/{id}/exercises/`) | Type | Mode | Règles (openGym) |
|---|---|---|---|
| `circuit` | string \| null | tous | jeton de groupe (≤ 40 caractères, taillé) partagé par des lignes **consécutives** (≥ 2). `null` = ligne hors circuit. |
| `circuit_mode` | `"circuit"` \| `"emom"` \| `"amrap"` \| null | tous | le jeton et le mode vont **ensemble** (les deux ou aucun). |
| `circuit_rounds` | int \| null | circuit | **exigé**, 1–50 (`LIMITS.rounds`). |
| `circuit_gap` | int \| null | circuit | optionnel, 0–300 s entre stations (`LIMITS.gap`) ; 0/`null` = enchaînement. |
| `circuit_rest` | int \| null | circuit | optionnel, 0–600 s entre tours (`sgRest`, défaut 0). |
| `circuit_every` | int \| null | emom | **exigé**, 10–600 s (`LIMITS.every`). |
| `circuit_count` | int \| null | emom | **exigé**, 1–99 minutes (`LIMITS.count`). |
| `circuit_cap` | int \| null | amrap | **exigé**, 60–3600 s (`LIMITS.cap`). |

### Règles

Par ligne (`WorkoutExerciseInputSerializer.validate`) :
- jeton ET mode **ensemble** (les deux ou aucun) → 400 ;
- configuration sans circuit (ex. `circuit_rounds` seul) → 400 ;
- chaque mode n'accepte que **ses** champs : champs exigés manquants → 400 ;
  champs d'un autre mode fournis → 400 ;
- les plages vivent sur les champs eux-mêmes (visibles OpenAPI).

Croisées entre lignes (`ReplaceWorkoutExercisesSerializer` —
`_validate_circuit_groups`) :
- les lignes d'un même jeton doivent être **consécutives** → 400 ;
- un groupe compte **au moins 2 lignes** → 400. **Écart assumé avec
  openGym** : chez eux un groupe d'une seule ligne est permis (EMOM à un
  exercice) ; ici « circuit » impulse un enchaînement ;
- tous les membres portent la **même configuration** (jeton + 6 champs) → 400
  (comme le `sgCircuit` d'openGym, recopié sur chaque membre) ;
- la prescription PAR ligne (séries, reps, pyramide) reste **indépendante** :
  une pyramide peut vivre dans un circuit.

Lecture (`WorkoutExerciseSerializer`) : les 8 champs sont toujours présents
(`null` = hors circuit / hors mode), même convention que la pyramide.

Le **player horlogé** est HORS périmètre (le `CircuitPlayer` d'openGym) :
l'ajout ne couvre que le **modèle et la prescription** ; l'exécution (pas de
travail/repos à l'heure, pause/reprise, résultats par round) sera un chantier
séparé.

### Tâches

- [x] `WorkoutExercise` : `circuit`, `circuit_mode` + 6 champs de
      configuration (migration `0004`).
- [x] `WorkoutExerciseInputSerializer` : règles PAR ligne (jeton ⇔ mode,
      champs exigés/interdits par mode) ; `ReplaceWorkoutExercisesSerializer`
      : règles DE GROUPE (`_validate_circuit_groups` : consécutives, ≥ 2,
      configuration cohérente).
- [x] Lecture : exposition des 8 champs nullable.
- [x] Service `replace_workout_exercises` : persistance des 8 champs.
- [x] Admin : colonnes circuit dans `list_display`.
- [x] Tests : round-trips (circuit/EMOM/AMRAP, deux circuits, pyramide dans
      un circuit, jeton taillé), rejets (ligne seule, non-contigus, config
      incohérente, jeton/mode isolés, plages), forme de lecture.
- [x] `openapi.yaml` régénéré (`make schema`).
- [x] Frontend : constructeur (cases à cocher → dialogue de configuration,
      badge + actions par membre) et détail (badge + résumé sur chaque
      membre) — fait côté web ; joueur horlogé : chantier séparé ultérieur.

## Critères d'acceptation
- Bibliothèque seedée consultable ; création d'un workout avec exercices ordonnés.
- `make check` passe.
