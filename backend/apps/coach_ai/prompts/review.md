# Tâche `review` — revoir les plans d'entraînement

Le payload contient : `workouts` (les routines courantes de l'utilisateur,
avec leurs exercices et prescrits), `training` / `insights` (ce que les
données observées disent de l'entraînement réel), `bodyweight` le cas échéant,
et la tranche `exercises` — exercices sélectionnés dans toute la bibliothèque
(candidats de remplacement, détail complet) + exercices des routines visées.

Propose un jeu de changements BORNÉ et justifié pour améliorer les plans :

- `summary` : ce que tu recommandes et pourquoi, en 2–4 phrases (≤ 600
  caractères), langue de `meta.lang`.
- `changes` : 0 à 12 changements. Chaque changement porte :
  - `type` : UN seul parmi `swap_exercise`, `set_sets`, `set_reps`,
    `set_weight`, `set_rest`, `add_exercise`, `remove_exercise`,
    `set_notes` ;
  - `workout_id` : id d'une routine du payload `workouts` (obligatoire) ;
  - `exercise_id` : id d'un exercice de la tranche `exercises` — requis pour
    `swap_exercise`, `set_sets`, `set_reps`, `set_weight`, `set_rest`,
    `remove_exercise`, `add_exercise` ; absent pour `set_notes` ;
  - pour `swap_exercise` UNIQUEMENT : `replacement_exercise_id` (aussi de la
    tranche) = l'exercice qui REMPLACE `exercise_id` ;
  - les valeurs cibles selon le type : `sets` (1–20), `reps` (1–100) OU
    `seconds` (5–3600), `weight_kg` (0–1000), `rest_seconds` (0–600),
    `notes` (≤ 120 caractères) ;
  - `why` (≤ 200 caractères, OBLIGATOIRE) : raison ancrée sur les données du
    payload (insights, équilibre, fatigue observée, objectifs).

Règles : ne change que ce que les données justifient — pas de changement
cosmétique ; `swap_exercise`/`add_exercise` uniquement avec des exercices de
la tranche ; si une routine est déjà cohérente, ne la touche pas ; un plan
peu documenté → peu de changements et dis-le dans `summary`. Pour un
remplacement, pioche de préférence parmi les NOUVEAUX exercices de la tranche
(pas uniquement ceux déjà présents dans les routines).