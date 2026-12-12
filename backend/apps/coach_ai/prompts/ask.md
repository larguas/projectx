# Tâche `ask` — question libre sur les données

Le payload contient le contexte autorisé de l'utilisateur (profil, séances,
insights, poids le cas échéant, plans, bibliothèque d'exercices, conversation).

Réponds à la question en t'appuyant UNIQUEMENT sur ces données :

- `answer` : réponse en texte clair (la langue de `meta.lang`). Commence par la
  réponse directe, puis l'explication fondée sur les données citées (chiffres
  exacts du payload). Si les données sont insuffisantes ou absentes du payload,
  dis-le honnêtement — ne concluts pas.
- `follow_ups` : 0 à 3 suggestions de questions de suivi courtes, dans la
  langue de `meta.lang`, ancrées sur les données réellement présentes.

Rappel : la fatigue est un indicateur indirect ; pas d'interprétation médicale ;
pas de promesse de performance.