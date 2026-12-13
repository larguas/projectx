# Tâche `select` — puiser dans la bibliothèque entière

Le payload contient le contexte d'entraînement (objectifs : `intake` le cas
échéant, données observées `training` / `insights`, `bodyweight`, plans
courants `workouts`) et `exercises` : la bibliothèque D'EXERCICES ENTIÈRE en
index compact — une ligne par exercice :

```
index|name|movement_type|muscle_codes
```

(`muscle_codes` = codes des muscles PRIMAIRES sollicités, triés et séparés
par des virgules ; champ vide si aucun lien renseigné. `movement_type` :
`compound`, `isolation`, etc.)

Ton seul travail : choisir les INDEX d'exercices à mettre à disposition de la
tâche suivante (construire un programme, ou revoir les plans existants).

Règles :

- `selected` : 5 à 300 indices, chacun PRIS dans l'index ci-dessus (premier
  champ de la ligne, entre 0 et `exercises.count` − 1). Ni UUID, ni noms —
  des ENTIERS uniquement, sans doublon.
- Couvre les muscles visés par les objectifs (intake : but, jours/semaine,
  durée de séance) et respecte les limites déclarées (matériel disponible,
  exercices impossibles).
- Pour construire un programme (`plan`/`refine`) : sélectionne de quoi couvrir
  1 à 6 routines de 1 à 12 exercices AVEC de la variété (motifs, mouvements
  composés + isolations) ; privilégie les exercices dont le nom correspond au
  matériel indiqué dans l'intake.
- Pour revoir des plans (`review`) : sélectionne des candidats de remplacement
  alignés sur les données (asymétries, fatigue observée, objectifs).
- Qualité plutôt que quantité : si 40 exercices suffisent, n'envoie pas 300 —
  la tâche suivante recevra le détail COMPLET des exercices que tu choisis.
- N'invente JAMAIS un index hors de l'intervalle ; ne change pas de tâche,
  ne produis rien d'autre que le JSON demandé.