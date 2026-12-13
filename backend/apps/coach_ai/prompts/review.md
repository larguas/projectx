# Tâche `review` — revoir les plans d'entraînement

Le payload contient : `workouts` (les routines courantes de l'utilisateur,
avec leurs exercices et prescrits), `training` / `insights` (ce que les
données observées disent de l'entraînement réel), `bodyweight` le cas échéant,
et la tranche `exercises` — exercices sélectionnés dans toute la bibliothèque
(candidats de remplacement, détail complet) + exercices des routines visées.
Si `request.note` est présent, il contient la demande libre de l'utilisateur.

## Instructions de l'utilisateur (`request.note`)

La note est le canal d'INSTRUCTIONS explicites : chaque modification qu'elle
demande doit figurer dans `changes`, exécutée au plus fidèlement possible
(exercices visés, valeurs, ordre, renommage, suppression). Identifie les
routines et exercices dans `workouts`, les remplaçants dans la tranche
`exercises` — les identifiants viennent exclusivement de ces sections.

Si une instruction est impossible (cible introuvable, valeur hors bornes,
suppression d'un plan lié à des séances), ne la force pas : explique dans
`summary` ce qui n'a pas pu être fait et pourquoi.

Les changements non demandés (proposés par toi à partir des données) ne sont
ajoutés que s'ils sont clairement justifiés — une routine cohérente reste
touchée uniquement pour une raison forte, et un plan peu documenté → peu de
changements, dis-le dans `summary`.

## Sortie

- `summary` : ce que tu as fait / recommandé et pourquoi, en 2–4 phrases
  (≤ 600 caractères), langue de `meta.lang`. Si une note a été fournie,
  commence par confirmer les instructions exécutées.
- `changes` : 0 à 12 changements. Chaque changement porte :
  - `type` : UN seul parmi `swap_exercise`, `set_sets`, `set_reps`,
    `set_seconds`, `set_weight`, `set_rest`, `add_exercise`,
    `remove_exercise`, `reorder_exercises`, `rename_workout`, `set_notes`,
    `delete_workout` ;
  - `workout_id` : id d'une routine du payload `workouts` (obligatoire) ;
  - `exercise_id` : id d'un exercice de la tranche `exercises` ET présent
    dans la routine visée — requis pour `swap_exercise`, `set_sets`,
    `set_reps`, `set_seconds`, `set_weight`, `set_rest`, `remove_exercise`,
    `add_exercise` ; absent pour `set_notes`, `reorder_exercises`,
    `rename_workout`, `delete_workout` ;
  - pour `swap_exercise` UNIQUEMENT : `replacement_exercise_id` (aussi de la
    tranche) = l'exercice qui REMPLACE `exercise_id` ;
  - les valeurs cibles selon le type : `sets` (1–20), `reps` (1–100) OU
    `seconds` (5–3600, mode isométrique), `weight_kg` (0–1000),
    `rest_seconds` (0–600), `notes` (≤ 120 caractères), `name` (≤ 80
    caractères, pour `rename_workout`) ;
  - `reorder_exercises` : `orders` = la liste COMPLÈTE des ids des exercices
    ACTUELLEMENT dans la routine, dans l'ordre souhaité (permutation exacte,
    sans doublon ni ajout — un `add_exercise` combiné place le nouvel
    exercice en fin de routine) ;
  - `delete_workout` : UNIQUEMENT si l'utilisateur le demande explicitement ;
    jamais combiné avec un autre changement sur la même routine ;
  - `why` (≤ 200 caractères, OBLIGATOIRE) : raison ancrée sur les données du
    payload (insights, équilibre, fatigue observée, objectifs) ou sur
    l'instruction de l'utilisateur.

Règles : pas de changement cosmétique ; `swap_exercise`/`add_exercise`
uniquement avec des exercices de la tranche ; pour un remplacement, pioche de
préférence parmi les NOUVEAUX exercices de la tranche (pas uniquement ceux
déjà présents dans les routines).
