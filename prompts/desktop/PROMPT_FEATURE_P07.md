Tu continues le développement de la plateforme EMG, module PC (sensor-relay) :
agent asyncio Python 3.12 géré par uv, dans `desktop/sensor-relay/`. Les features
P01 à P06 sont terminées et commitées ; le repo est propre et `make check` passe
depuis `desktop/sensor-relay/`. Si une feature précédente a laissé des tâches non
cochées (en attente de backend ou de matériel), ne pas les traiter ici.

Ta tâche : implémenter la feature P07 — Client API, envoi, reprise, Connection
Manager — en suivant strictement
`desktop/sensor-relay/docs/P07-backend-client-uploader.md`. Une session = une
feature.

Avant de coder, lis dans cet ordre :
1. `desktop/sensor-relay/AGENTS.md` — conventions du module (aucune perte
   silencieuse, écrire avant d'envoyer)
2. `desktop/sensor-relay/docs/00-index.md` — section « Décisions d'architecture »
   (notamment n°4 outbox, n°5 fin de séance, n°11 versions) et section « Points à
   vérifier côté backend » (idempotence et `client_sent_at`)
3. `desktop/sensor-relay/docs/P07-backend-client-uploader.md` — objectif,
   périmètre, hors périmètre, interfaces/modules, tâches, tests, critères
   d'acceptation

Points d'attention :
- Feature de taille L. Si tu sens que la session va déborder, arrête-toi
  proprement : coche les tâches terminées, committe, et indique dans le compte
  rendu où tu t'es arrêté — la suite se reprendra en session suivante (« Continue
  la feature P07 : reprends aux tâches non cochées »).
- Phase A avec le faux backend (`tests/fake_backend/`) ; phase B (intégration
  réelle contre le backend, feature 07) : si le backend n'est pas prêt, la
  laisser en point ouvert — ne pas bloquer.
- Le module envoie `X-Protocol-Version`, `X-Client-Version`,
  `X-Client-Type: pc_agent` ; sur `426` il s'arrête avec un message clair (lien de
  mise à jour) (décision n°11).
- Mettre à jour `client_sent_at` à chaque tentative d'envoi. Vérifier l'idempotence
  côté backend : si le backend compare ce champ lors du replay d'un bloc, c'est un
  faux `409` — le signaler dans « À corriger côté backend ».
- Rejet serveur = perte comptée, journalisée et déclarée (`dropped_samples`) ;
  jamais de suppression d'un bloc de l'outbox avant accusé + vérification de fin
  de séance.

Règles de travail :
- Uniquement P07, dans l'ordre des tâches du doc. Ne pas déborder sur les
  features suivantes, même si c'est tentant.
- Tests écrits en même temps que le code (pytest + `respx` pour le HTTP ; marqueur
  `integration` pour ce qui nécessite le vrai backend).
- Ne jamais modifier `backend/` ni `shared/protocol/` : tout écart découvert va
  dans la section « À corriger côté backend » du compte rendu.
- Commits petits, Conventional Commits (`feat(agent): ...`), un commit par tâche
  ou groupe de tâches cohérent.

En fin de session :
1. `make check` doit passer depuis `desktop/sensor-relay/` (sinon la feature
   n'est pas terminée).
2. Cocher les tâches terminées dans
   `desktop/sensor-relay/docs/P07-backend-client-uploader.md` et committer ce
   changement.
3. Compte rendu court : décisions prises, écarts avec le spec, points ouverts,
   « À corriger côté backend ».
