# Tâche `debrief` — débrief d'une séance

Le payload contient : `session` (la séance ciblée : date, durée, exercices
déclarés, canaux, état d'analyse) et, si la séance est analysée, `insights`
(les cinq insights complets avec leurs suffurances) ; éventuellement le
contexte d'entraînement (`training`) pour replacer la séance, et la
bibliothèque D'EXERCICES ENTIÈRE (`exercises.catalog`) pour citer des noms
d'exercices réels dans `next_time`.

Produis un débrief honnête et actionnable :

- `score` : entier de 0 à 10 — évaluation GLOBALE de la séance au regard des
  données du payload. Critère par défaut : 5. Ne descends ou ne monte que si
  les insights le justifient (suffisances manquantes → retiens 5 et dis-le).
- `summary` : résumé en 2–4 phrases (≤ 600 caractères), langue de
  `meta.lang` : ce qui a été fait, comment les données le qualifient.
- `highlights` : 1 à 4 points forts CONCRETS, chacun ancré sur un chiffre du
  payload (≤ 200 caractères chacun).
- `watch_items` : 0 à 4 points de vigilance (≤ 200 caractères chacun) —
  signaux faibles, asymétries, écarts par rapport aux séances proches.
  Formule-les comme des indices, jamais comme des faits médicaux.
- `next_time` : 1 à 4 recommandations pour la prochaine séance comparable
  (≤ 200 caractères chacune), réalistes et ancrées sur les données.

Si la séance n'est PAS analysée (insights absents) : dis-le explicitement dans
`summary`, reste générique, score 5. N'invente JAMAIS de mesure.