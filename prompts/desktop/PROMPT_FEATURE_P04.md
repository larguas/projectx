Tu continues le développement de la plateforme EMG, module PC (sensor-relay) :
agent asyncio Python 3.12 géré par uv, dans `desktop/sensor-relay/`. Les features
P01 à P03 sont terminées et commitées ; le repo est propre et `make check` passe
depuis `desktop/sensor-relay/`. Si une feature précédente a laissé des tâches non
cochées (en attente de backend ou de matériel), ne pas les traiter ici.

Ta tâche : implémenter la feature P04 — Collector, Validator, Buffer, Formatter —
en suivant strictement `desktop/sensor-relay/docs/P04-pipeline.md`. Une session =
une feature.

Avant de coder, lis dans cet ordre :
1. `desktop/sensor-relay/AGENTS.md` — conventions du module (aucune perte
   silencieuse, pas d'appel bloquant dans la boucle asyncio, marqueurs de tests)
2. `desktop/sensor-relay/docs/00-index.md` — section « Décisions d'architecture »
   (notamment n°3 : chaîne capteur → collector → validator → buffer → formatter →
   outbox ; n°10 : traitement léger seulement)
3. `desktop/sensor-relay/docs/P04-pipeline.md` — objectif, périmètre, hors
   périmètre, interfaces/modules, tâches, tests, critères d'acceptation

Points d'attention :
- Feature de taille L. Si tu sens que la session va déborder, arrête-toi
  proprement : coche les tâches terminées, committe, et indique dans le compte
  rendu où tu t'es arrêté — la suite se reprendra en session suivante (« Continue
  la feature P04 : reprends aux tâches non cochées »).
- Cette feature couvre jusqu'au formatter ; l'outbox est P05. Le pipeline doit
  fonctionner de bout en bout avec le capteur simulé/replay (P03) et un faux
  destinataire (ex. écriture mémoire ou fichier), sans outbox ni réseau.
- Contrôles de qualité locaux simples seulement : signal plat, saturation, pertes
  (décision n°10) ; le moteur de signal reste côté backend. Toute perte est
  comptée, journalisée et exposée dans le statut — jamais silencieuse.

Règles de travail :
- Uniquement P04, dans l'ordre des tâches du doc. Ne pas déborder sur les
  features suivantes, même si c'est tentant.
- Tests écrits en même temps que le code (pytest + marqueurs selon AGENTS.md).
- Ne jamais modifier `backend/` ni `shared/protocol/` : tout écart découvert va
  dans la section « À corriger côté backend » du compte rendu.
- Commits petits, Conventional Commits (`feat(agent): ...`), un commit par tâche
  ou groupe de tâches cohérent.

En fin de session :
1. `make check` doit passer depuis `desktop/sensor-relay/` (sinon la feature
   n'est pas terminée).
2. Cocher les tâches terminées dans `desktop/sensor-relay/docs/P04-pipeline.md`
   et committer ce changement.
3. Compte rendu court : décisions prises, écarts avec le spec, points ouverts,
   « À corriger côté backend ».
