Tu continues le développement de la plateforme EMG, module PC (sensor-relay) :
agent asyncio Python 3.12 géré par uv, dans `desktop/sensor-relay/`. Les features
P01 à P09 sont terminées et commitées ; le repo est propre et `make check` passe
depuis `desktop/sensor-relay/`. Si une feature précédente a laissé des tâches non
cochées (en attente de backend ou de matériel), ne pas les traiter ici.

Ta tâche : implémenter la feature P10 — Adaptateur BLE (bleak) + profil du capteur
— en suivant strictement `desktop/sensor-relay/docs/P10-ble-adapter-macos.md`. Une
session = une feature.

Avant de coder, lis dans cet ordre :
1. `desktop/sensor-relay/AGENTS.md` — conventions du module (adaptateur par
   capteur, code dépendant de l'OS dans `platform/` ou un adaptateur)
2. `desktop/sensor-relay/docs/00-index.md` — sections « Lien avec le spike backend
   (06b) » et « Décisions d'architecture » (n°2 : profil + parser pur + transport)
3. `documentation/acquisition-protocol/SENSOR_FINDINGS.md` — constats réels du
   capteur issus du spike 06b (connexion, trames, débits, timestamps)
4. `desktop/sensor-relay/docs/P10-ble-adapter-macos.md` — objectif, périmètre, hors
   périmètre, interfaces/modules, tâches, tests, critères d'acceptation

Points d'attention :
- Dépendance au spike 06b : si `SENSOR_FINDINGS.md` est manquant ou incomplet sur
  un point (format de trame, MTU, services/characteristics…), NE PAS INVENTER de
  valeur — arrête-toi avant ce point et signale-le clairement dans le compte rendu.
- Feature de taille L. Si tu sens que la session va déborder, arrête-toi
  proprement : coche les tâches terminées, committe, et indique dans le compte
  rendu où tu t'es arrêté — la suite se reprendra en session suivante (« Continue
  la feature P10 : reprends aux tâches non cochées »).
- L'adaptateur se branche sur l'interface capteur de P03 : profil + parser pur
  (`bytes → frames`) + transport bleak ; le reste du code ne connaît jamais le
  modèle de capteur.
- Tests avec le vrai capteur → marqueur `hardware` (ignoré par défaut) ; code
  spécifique macOS auto-skip ailleurs via le marqueur `macos`. Le parser pur est
  testé sans matériel sur des trames d'exemple issues du spike.
- La commande `sensors dump` remplace le script jetable du spike
  (`scripts/sensor_spike/read_sensor.py`).

Règles de travail :
- Uniquement P10, dans l'ordre des tâches du doc. Ne pas déborder sur les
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
   `desktop/sensor-relay/docs/P10-ble-adapter-macos.md` et committer ce
   changement.
3. Compte rendu court : décisions prises, écarts avec le spec (et avec
   SENSOR_FINDINGS.md), points ouverts, « À corriger côté backend ».
