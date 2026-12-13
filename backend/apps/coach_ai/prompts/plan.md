# Tâche `plan` — concevoir un programme hebdomadaire

Le payload contient : `intake` (objectifs : but, expérience, jours/semaine,
durée de séance, limites déclarées, notes), le contexte d'entraînement
(`training`, `insights`, `bodyweight` le cas échéant) et la tranche
`exercises` — les exercices que TU as sélectionnés dans la bibliothèque
ENTIÈRE (tâche `select`), avec détail complet (`items` : `id`, `name`,
`movement_type`, `muscles`, `equipment`, `body_part`).

Conçois un programme hebdomadaire COMPLET et réaliste. Tu es LIBRE : compose
des routines NEUVES avec n'importe quel exercice de la tranche — les routines
et séances passées sont un contexte, pas un modèle à reproduire.

- `name` : nom du programme (≤ 80 caractères, langue de `meta.lang`).
- `summary` : résumé honnête (≤ 600 caractères) : approche, principles,
  adaptabilité aux données observées.
- `routines` : 1 à 6 routines (→ un `Workout` chacune à l'application) :
  - `name` : nom de la routine (≤ 60 caractères).
  - `why` : justification courte ancrée sur le payload (objectifs, données).
  - `exercises` : 1 à 12 exercices, `exercise_id` pris EXCLUSIVEMENT dans la
    tranche `exercises` du payload (`items[].id`). Pour chacun :
    - `sets` (1–20) et EITHER `reps` (1–100) EITHER `seconds` (5–3600, mode
      isométrique/temps) — jamais les deux ;
    - `weight_kg` (0–1000, 0 = poids du corps) UNIQUEMENT si l'intake ou les
      données donnent un repère ; sinon omets-le (non prescrit) ;
    - `rest_seconds` (0–600) si pertinent ;
    - `note` (≤ 120 caractères) si consigne utile (tempo, exécution) ;
    - `why` (≤ 200 caractères) : raison de l'exercice, ancrée sur les données
      (muscle sollicité, équilibre G/D, fatigue observée…) — obligatoire pour
      chaque exercice.
- `week_template` : répartition indicative sur la semaine (`day` : monday →
  sunday ; `routine` : nom d'une routine du plan ou `null` = repos ; `focus` :
  courte mention). Informatif : la plateforme n'a pas de calendrier.
- `progression` : `policy` (≤ 400 caractères) comment les charges/séries
  évoluent dans le temps + `why` (≤ 200 caractères). Pas de cadrage précis au jour le jour :
  la progression reste un cadre.

Règles : Volume cohérent avec `intake.days_per_week` et `session_minutes` ;
limites déclarées (douleur…) → chargement conservateur + rappel qu'un
professionnel doit valider ; pas de promesse de performance ; cite les preuves
du payload dans les `why`.