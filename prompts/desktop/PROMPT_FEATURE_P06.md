Tu continues le développement de la plateforme EMG, module PC (sensor-relay) :
agent asyncio Python 3.12 géré par uv, dans `desktop/sensor-relay/`. Les features
P01 à P05 sont terminées et commitées ; le repo est propre et `make check` passe
depuis `desktop/sensor-relay/`. Si une feature précédente a laissé des tâches non
cochées (en attente de backend ou de matériel), ne pas les traiter ici.

Ta tâche : implémenter la feature P06 — Connexion « device code », trousseau,
refresh — en suivant strictement `desktop/sensor-relay/docs/P06-auth.md`. Une
session = une feature.

Avant de coder, lis dans cet ordre :
1. `desktop/sensor-relay/AGENTS.md` — conventions du module (aucun secret en
   clair, logs sans jetons ni en-têtes d'autorisation)
2. `desktop/sensor-relay/docs/00-index.md` — section « Décisions d'architecture »
   (notamment n°6 : flux device code, jetons dans le trousseau OS) et table des
   prérequis backend (P06 ← backend 02)
3. `desktop/sensor-relay/docs/P06-auth.md` — objectif, périmètre, hors périmètre,
   interfaces/modules, tâches, tests, critères d'acceptation

Points d'attention :
- Prérequis : feature backend 02 (flux device code, refresh). Si elle n'est pas
  livrée : implémente contre le faux backend (`tests/fake_backend/`), laisse les
  tests d'intégration réels non cochés et explique-le dans le compte rendu. Ne
  bloque pas la session sur ça.
- Jetons dans le trousseau de l'OS (`keyring`) ; jamais de secret global ni de
  mot de passe saisi dans le module (décision n°6).
- Les logs ne contiennent JAMAIS d'échantillons, de jetons ni d'en-têtes
  d'autorisation : ajouter un test qui le vérifie si le doc l'exige.

Règles de travail :
- Uniquement P06, dans l'ordre des tâches du doc. Ne pas déborder sur les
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
2. Cocher les tâches terminées dans `desktop/sensor-relay/docs/P06-auth.md` et
   committer ce changement.
3. Compte rendu court : décisions prises, écarts avec le spec, points ouverts,
   « À corriger côté backend ».
