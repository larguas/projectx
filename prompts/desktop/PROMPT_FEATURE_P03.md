Tu continues le développement de la plateforme EMG, module PC (sensor-relay) :
agent asyncio Python 3.12 géré par uv, dans `desktop/sensor-relay/`. Les features
P01 « Socle » et P02 « Cœur protocole » sont terminées et commitées ; le repo est
propre et `make check` passe depuis `desktop/sensor-relay/`.

Ta tâche : implémenter la feature P03 — Interface capteur, Device Manager,
capteur simulé/replay — en suivant strictement
`desktop/sensor-relay/docs/P03-adapters-replay.md`. Une session = une feature.

Avant de coder, lis dans cet ordre :
1. `desktop/sensor-relay/AGENTS.md` — conventions du module (aucune perte
   silencieuse, code dépendant de l'OS dans `platform/`, marqueurs de tests,
   commandes)
2. `desktop/sensor-relay/docs/00-index.md` — section « Décisions d'architecture »
   (notamment n°2 : adaptateur par capteur = profil + parser pur + transport) et
   table des prérequis backend
3. `desktop/sensor-relay/docs/P03-adapters-replay.md` — objectif, périmètre, hors
   périmètre, interfaces/modules, tâches, tests, critères d'acceptation

Points d'attention :
- Chaque capteur = profil + parser pur (`bytes → frames`) + transport ; le reste
  du code ne connaît jamais le modèle de capteur (décision n°2). Les adaptateurs
  BLE et série (P10/P11) brancheront sur cette interface.
- L'adaptateur simulé/replay doit être réutilisable par la suite : tests du
  pipeline (P04) et `make run-fake` (daemon avec capteur simulé + faux backend).
- Pas de matériel réel dans cette feature : tout ce qui est testable sans
  capteur l'est maintenant ; ce qui nécessite le vrai capteur va sous le marqueur
  `hardware` (ignoré par défaut).

Règles de travail :
- Uniquement P03, dans l'ordre des tâches du doc. Ne pas déborder sur les
  features suivantes, même si c'est tentant.
- Tests écrits en même temps que le code (pytest + marqueurs `hardware`/`macos`/
  `integration`/`soak` selon AGENTS.md).
- Ne jamais modifier `backend/` ni `shared/protocol/` : tout écart découvert va
  dans la section « À corriger côté backend » du compte rendu.
- Commits petits, Conventional Commits (`feat(agent): ...`), un commit par tâche
  ou groupe de tâches cohérent.

En fin de session :
1. `make check` doit passer depuis `desktop/sensor-relay/` (sinon la feature
   n'est pas terminée).
2. Cocher les tâches terminées dans `desktop/sensor-relay/docs/P03-adapters-replay.md`
   et committer ce changement.
3. Compte rendu court : décisions prises, écarts avec le spec, points ouverts,
   « À corriger côté backend ».
