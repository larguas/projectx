Tu continues le développement de la plateforme EMG, module PC (sensor-relay) :
agent asyncio Python 3.12 géré par uv, dans `desktop/sensor-relay/`. Les features
P01 à P08 sont terminées et commitées ; le repo est propre et `make check` passe
depuis `desktop/sensor-relay/`. Si une feature précédente a laissé des tâches non
cochées (en attente de backend ou de matériel), ne pas les traiter ici.

Ta tâche : implémenter la feature P09 — API locale sécurisée + CLI + daemon — en
suivant strictement `desktop/sensor-relay/docs/P09-control-api-cli.md`. Une
session = une feature.

Avant de coder, lis dans cet ordre :
1. `desktop/sensor-relay/AGENTS.md` — conventions du module (structure, commandes
   Makefile, marqueurs de tests)
2. `desktop/sensor-relay/docs/00-index.md` — section « Décisions d'architecture »
   (notamment n°1 : cœur headless, l'UI/la CLI sont des clients de l'API locale ;
   n°7 : API locale sécurisée 127.0.0.1)
3. `desktop/sensor-relay/docs/P09-control-api-cli.md` — objectif, périmètre, hors
   périmètre, interfaces/modules, tâches, tests, critères d'acceptation

Points d'attention :
- API locale : 127.0.0.1 uniquement, jeton local, contrôle strict de `Host`/
  `Origin` (décision n°7) — une page web quelconque ne doit pas pouvoir piloter le
  module. Prévoir des tests qui vérifient le rejet (mauvais Origin, accès distant).
- Aucune logique métier dans la CLI ou l'API : elles sont des clients du cœur
  headless (décision n°1).
- À la fin, `make run` et `make run-fake` doivent fonctionner de bout en bout
  (capteur simulé → pipeline → outbox → faux backend), pilotables via la CLI.

Règles de travail :
- Uniquement P09, dans l'ordre des tâches du doc. Ne pas déborder sur les
  features suivantes, même si c'est tentant.
- Tests écrits en même temps que le code (pytest + marqueurs selon AGENTS.md).
- Ne jamais modifier `backend/` ni `shared/protocol/` : tout écart découvert va
  dans la section « À corriger côté backend » du compte rendu.
- Commits petits, Conventional Commits (`feat(agent): ...`), un commit par tâche
  ou groupe de tâches cohérent.

En fin de session :
1. `make check` doit passer depuis `desktop/sensor-relay/` (sinon la feature
   n'est pas terminée).
2. Cocher les tâches terminées dans
   `desktop/sensor-relay/docs/P09-control-api-cli.md` et committer ce changement.
3. Compte rendu court : décisions prises, écarts avec le spec, points ouverts,
   « À corriger côté backend ».
