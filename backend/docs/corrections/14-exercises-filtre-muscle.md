# 14 — Filtre par muscle individuel sur `GET /exercises/`

## Problème constaté

`GET /api/v1/exercises/` ne permettait de filtrer les exercices que par
**groupe musculaire** (`?muscles__muscle_group={uuid}`). Le frontend a besoin
de filtrer par **muscle individuel** (ex. « tous les exercices qui travaillent
le biceps brachii ») — impossible sans relire la liste complète et filtrer en
client, ou interroger le catalogue muscles puis croiser les liens.

## Correction

Nouveau paramètre de requête `muscle` sur l'opération `exercises_list`, porté
par un `FilterSet` dédié (`ExerciseFilter`, `apps/exercises/views.py`) qui
remplace le tuple `filterset_fields` :

- `muscle = ModelChoiceFilter(field_name="muscles", queryset=Muscle.objects…)`
  — renvoie les exercices possédant ce muscle, **tous rôles confondus**
  (`primary` / `secondary` / `stabilizer`) ; le rôle est porté par la table
  intermédiaire `ExerciseMuscle` et n'est pas un critère de filtrage ici ;
- les filtres existants sont repris en déclarés (mêmes sémantiques, mêmes noms
  de paramètres) : `is_global`, `is_archived`, `movement_type`,
  `muscles__muscle_group`.

Décisions :

- **Type de valeur : UUID (pk)**, cohérent avec le reste de l'API — le filtre
  existant `muscles__muscle_group` prend déjà un uuid, et les muscles y sont
  référencés par leur pk partout (canaux de setup/séance, liens d'exercices).
  Le `code` machine du muscle n'est pas une clé publique de l'API.
- **`ModelChoiceFilter`** (et non `UUIDFilter`) : un uuid inconnu renvoie une
  erreur de requête 400 — même comportement que le filtre existant par groupe
  musculaire, qui génère aussi un `ModelChoiceFilter`.

Fichiers touchés : `apps/exercises/views.py` (+ tests, + régénération de
`openapi.yaml`).

## Contrat API

- `GET /api/v1/exercises/?muscle={uuid}` → liste paginée des exercices visibles
  du demandeur possédant ce muscle (tous rôles confondus) ;
- `muscle` est optionnel et combinable avec les autres filtres (`AND`) ;
- uuid de muscle inconnu → `400` (erreur de validation, format d'erreur
  standard).

## Tests

Deux tests ajoutés dans `apps/exercises/tests/test_exercise_list_create.py` :

- `test_filter_by_muscle_any_role` : un exercice lié en `primary` et un autre
  en `stabilizer` passent le filtre ; un exercice sans lien est exclu ;
- `test_filter_by_muscle_unknown_id_400` : uuid inconnu → 400.

La vérification du schéma est assurée par `make schema-check` (la dérive échoue
la suite) : le paramètre `muscle` apparaît sur l'opération `exercises_list`.

## À savoir côté frontend

- Relancer `make api-client` : l'opération `exercises_list` gagne le paramètre
  de requête optionnel `muscle` (string/uuid).
- Usage attendu : filtrer les exercices par muscle du catalogue
  (`GET /api/v1/muscles/`) en passant la **pk** du muscle, pas son `code`.
- Le filtre est cumulable avec `muscles__muscle_group`, `is_global`,
  `is_archived`, `movement_type` et `search` (combinaison en `AND`).
