Tu continues le développement de la plateforme EMG, module PC (sensor-relay) :
agent asyncio Python 3.12 géré par uv, dans `desktop/sensor-relay/`. Les features
P01 à P10 sont terminées et commitées ; le repo est propre et `make check` passe
depuis `desktop/sensor-relay/`. Si une feature précédente a laissé des tâches non
cochées (en attente de backend ou de matériel), ne pas les traiter ici.

Ta tâche : implémenter la feature P11 — Adaptateur USB/série (si le capteur en a
besoin) — en suivant strictement `desktop/sensor-relay/docs/P11-serial-adapter.md`.
Une session = une feature.

Avant de coder, lis dans cet ordre :
1. `desktop/sensor-relay/AGENTS.md` — conventions du module (adaptateur par
   capteur, pas d'appel bloquant dans la boucle asyncio)
2. `desktop/sensor-relay/docs/00-index.md` — sections « Lien avec le spike backend
   (06b) » et « Décisions d'architecture » (n°2 : profil + parser pur + transport)
3. `documentation/acquisition-protocol/SENSOR_FINDINGS.md` — constats réels du
   capteur issus du spike 06b (connexion, trames, débits, timestamps)
4. `desktop/sensor-relay/docs/P11-serial-adapter.md` — objectif, périmètre, hors
   périmètre, interfaces/modules, tâches, tests, critères d'acceptation

Points d'attention :
- Dépendance au spike 06b : si `SENSOR_FINDINGS.md` est manquant ou incomplet sur
  un point (baud rate, trames, parité…), NE PAS INVENTER de valeur — arrête-toi
  avant ce point et signale-le clairement dans le compte rendu.
- Si les constats montrent que le capteur n'a pas besoin d'USB/série, livre ce que
  le doc prévoit (infrastructure ou conclusion explicite) et marque les points
  ouverts en conséquence — ne pas inventer un besoin.
- L'adaptateur se branche sur l'interface capteur de P03 : profil + parser pur
  (`bytes → frames`) + transport pyserial ; le reste du code ne connaît jamais le
  modèle de capteur.
- `pyserial` est bloquant : tout accès série passe par un exécuteur/thread, jamais
  dans la boucle asyncio.
- Tests avec le vrai matériel → marqueur `hardware` (ignoré par défaut) ; le
  parser pur est testé sans matériel sur des trames d'exemple issues du spike.

Règles de travail :
- Uniquement P11, dans l'ordre des tâches du doc. Ne pas déborder sur les
  features suivantes, même si c'est tentant.
- Tests écrits en même temps que le code (pytest + marqueurs selon AGENTS.md).
- Ne jamais modifier `backend/` ni `shared/protocol/` : tout écart entre les
  constats du spike et le protocole figé va dans la section « À corriger côté
  backend » du compte rendu.
- Commits petits, Conventional Commits (`feat(agent): ...`), un commit par tâche
  ou groupe de tâches cohérent.

En fin de session :
1. `make check` doit passer depuis `desktop/sensor-relay/` (sinon la feature
   n'est pas terminée).
2. Cocher les tâches terminées dans
   `desktop/sensor-relay/docs/P11-serial-adapter.md` et committer ce changement.
3. Compte rendu court : décisions prises, écarts avec le spec (et avec
   SENSOR_FINDINGS.md), points ouverts, « À corriger côté backend ».
