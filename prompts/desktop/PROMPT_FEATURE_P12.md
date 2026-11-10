Tu continues le développement de la plateforme EMG, module PC (sensor-relay) :
agent asyncio Python 3.12 géré par uv, dans `desktop/sensor-relay/`. Les features
P01 à P11 sont terminées et commitées ; le repo est propre et `make check` passe
depuis `desktop/sensor-relay/`. Si une feature précédente a laissé des tâches non
cochées (en attente de backend ou de matériel), ne pas les traiter ici.

Ta tâche : implémenter la feature P12 — UI locale + barre de menus macOS — en
suivant strictement `desktop/sensor-relay/docs/P12-local-ui-menubar.md`. Une
session = une feature.

Avant de coder, lis dans cet ordre :
1. `desktop/sensor-relay/AGENTS.md` — conventions du module (structure, `ui/`,
   code dépendant de l'OS dans `platform/`)
2. `desktop/sensor-relay/docs/00-index.md` — section « Décisions d'architecture »
   (n°1 : cœur headless, l'UI est un client de l'API locale) et section « Décisions
   à prendre par toi » (stack UI : React + Vite par défaut, alternative htmx)
3. `desktop/sensor-relay/docs/P12-local-ui-menubar.md` — objectif, périmètre, hors
   périmètre, interfaces/modules, tâches, tests, critères d'acceptation

Points d'attention :
- Feature de taille L. Si tu sens que la session va déborder, arrête-toi
  proprement : coche les tâches terminées, committe, et indique dans le compte
  rendu où tu t'es arrêté — la suite se reprendra en session suivante (« Continue
  la feature P12 : reprends aux tâches non cochées »).
- La décision « stack UI » appartient à l'utilisateur : recommande React + Vite
  (défaut du 00-index, même stack que le frontend) et procède avec ce défaut en
  signalant clairement la décision dans le compte rendu.
- Aucune logique métier dans l'UI (décision n°1) : elle est un client de l'API
  locale sécurisée de P09 (jeton local, 127.0.0.1). La UI ne parle jamais
  directement au backend ni au capteur.
- UI statique embarquée dans le package (servie par Python) + tray/barre de menus
  macOS ; le code macOS vit dans `platform/` et est auto-skip ailleurs
  (marqueur `macos`).

Règles de travail :
- Uniquement P12, dans l'ordre des tâches du doc. Ne pas déborder sur les
  features suivantes, même si c'est tentant.
- Tests écrits en même temps que le code (pytest + marqueurs selon AGENTS.md) ;
  les tests portent sur l'API consommée et l'intégration UI ↔ API locale, pas sur
  le rendu pixel par pixel.
- Ne jamais modifier `backend/` ni `shared/protocol/` : tout écart découvert va
  dans la section « À corriger côté backend » du compte rendu.
- Commits petits, Conventional Commits (`feat(agent): ...`), un commit par tâche
  ou groupe de tâches cohérent.

En fin de session :
1. `make check` doit passer depuis `desktop/sensor-relay/` (sinon la feature
   n'est pas terminée).
2. Cocher les tâches terminées dans
   `desktop/sensor-relay/docs/P12-local-ui-menubar.md` et committer ce changement.
3. Compte rendu court : décisions prises (dont stack UI), écarts avec le spec,
   points ouverts, « À corriger côté backend ».
