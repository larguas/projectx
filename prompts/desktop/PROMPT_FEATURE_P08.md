Tu continues le développement de la plateforme EMG, module PC (sensor-relay) :
agent asyncio Python 3.12 géré par uv, dans `desktop/sensor-relay/`. Les features
P01 à P07 sont terminées et commitées ; le repo est propre et `make check` passe
depuis `desktop/sensor-relay/`. Si une feature précédente a laissé des tâches non
cochées (en attente de backend ou de matériel), ne pas les traiter ici.

Ta tâche : implémenter la feature P08 — Déroulé d'une séance, reprise après
crash, calibration, marqueurs — en suivant strictement
`desktop/sensor-relay/docs/P08-session-orchestration.md`. Une session = une
feature.

Avant de coder, lis dans cet ordre :
1. `desktop/sensor-relay/AGENTS.md` — conventions du module (aucune perte
   silencieuse, écrire avant d'envoyer)
2. `desktop/sensor-relay/docs/00-index.md` — section « Décisions d'architecture »
   (notamment n°4 outbox/reprise, n°5 fin de séance, n°9 horloge avec trous
   visibles) et table des prérequis backend (P08 ← backend 03, 04, 05b, 06)
3. `desktop/sensor-relay/docs/P08-session-orchestration.md` — objectif, périmètre,
   hors périmètre, interfaces/modules, tâches, tests, critères d'acceptation

Points d'attention :
- Feature de taille L. Si tu sens que la session va déborder, arrête-toi
  proprement : coche les tâches terminées, committe, et indique dans le compte
  rendu où tu t'es arrêté — la suite se reprendra en session suivante (« Continue
  la feature P08 : reprends aux tâches non cochées »).
- Prérequis backend : 03 (accès/scopes), 04 (devices), 05b (setups), 06 (séances,
  annotations). Si ce n'est pas livré : implémente contre le faux backend et laisse
  les tests d'intégration réels non cochés. Ne bloque pas la session sur ça.
- `complete` n'est appelé qu'après envoi ET accusé de tous les blocs (décision
  n°5) ; le backend refuse les blocs sur une séance non `recording`.
- Reprise après crash : une séance interrompue en cours doit reprendre sans perte
  ni doublon, grâce à l'outbox (P05) et au Connection Manager (P07). Prévoir un
  test qui simule le crash au milieu de la séance.
- Une coupure d'acquisition crée un trou visible dans les timestamps, jamais un
  recollage (décision n°9, horloge P02).

Règles de travail :
- Uniquement P08, dans l'ordre des tâches du doc. Ne pas déborder sur les
  features suivantes, même si c'est tentant.
- Tests écrits en même temps que le code (pytest + marqueurs selon AGENTS.md ;
  `integration` pour ce qui nécessite le vrai backend).
- Ne jamais modifier `backend/` ni `shared/protocol/` : tout écart découvert va
  dans la section « À corriger côté backend » du compte rendu.
- Commits petits, Conventional Commits (`feat(agent): ...`), un commit par tâche
  ou groupe de tâches cohérent.

En fin de session :
1. `make check` doit passer depuis `desktop/sensor-relay/` (sinon la feature
   n'est pas terminée).
2. Cocher les tâches terminées dans
   `desktop/sensor-relay/docs/P08-session-orchestration.md` et committer ce
   changement.
3. Compte rendu court : décisions prises, écarts avec le spec, points ouverts,
   « À corriger côté backend ».
