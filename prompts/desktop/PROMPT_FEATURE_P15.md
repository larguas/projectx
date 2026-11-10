Tu continues le développement de la plateforme EMG, module PC (sensor-relay) :
agent asyncio Python 3.12 géré par uv, dans `desktop/sensor-relay/`. Les features
P01 à P14 sont terminées et commitées ; le repo est propre et `make check` passe
depuis `desktop/sensor-relay/`. Si une feature précédente a laissé des tâches non
cochées (en attente de backend ou de matériel), ne pas les traiter ici.

Ta tâche : implémenter la feature P15 — Port Windows — en suivant strictement
`desktop/sensor-relay/docs/P15-windows-port.md`. Une session = une feature.

Avant de coder, lis dans cet ordre :
1. `desktop/sensor-relay/AGENTS.md` — conventions du module (tout code dépendant
   de l'OS vit dans `platform/` ou un adaptateur ; test garde-fou P01 contre les
   fuites OS)
2. `desktop/sensor-relay/docs/00-index.md` — section « Décisions d'architecture »
   (n°8 : multi-plateforme, CI macOS + Linux dès P01, Windows en P15) et section
   « Parcours le plus court » (le MVP reste macOS ; Windows est un port)
3. `desktop/sensor-relay/docs/P15-windows-port.md` — objectif, périmètre, hors
   périmètre, interfaces/modules, tâches, tests, critères d'acceptation

Points d'attention :
- Le port passe par la couche `platform/` (ex. `windows.py` à côté de `macos.py` /
  `generic.py`) et les adaptateurs capteurs : aucune modification du cœur pour des
  raisons OS. Pas de chemin en dur, pas de `fcntl`/`os.getuid` hors `platform/` —
  le test garde-fou de P01 doit continuer à passer.
- Adapter les points macOS-specific identifiés dans les features précédentes :
  trousseau (keyring), tray/barre de menus (P12), packaging (P14 → équivalent
  Windows si le doc le prévoit), permissions capteur.
- `make check` doit rester vert sous macOS et Linux après le port ; ajouter la CI
  Windows si le doc l'exige (`.github/workflows/`).
- Ce qui ne peut pas être testé sans machine Windows va sous un marqueur dédié
  (selon le doc) et est listé en point ouvert — ne pas simuler de comportement
  Windows non vérifié.

Règles de travail :
- Uniquement P15, dans l'ordre des tâches du doc. Ne pas déborder au-delà.
- Tests écrits en même temps que le code (pytest + marqueurs selon AGENTS.md).
- Ne jamais modifier `backend/` ni `shared/protocol/` : tout écart découvert va
  dans la section « À corriger côté backend » du compte rendu.
- Commits petits, Conventional Commits (`feat(agent): ...`), un commit par tâche
  ou groupe de tâches cohérent.

En fin de session :
1. `make check` doit passer depuis `desktop/sensor-relay/` (sinon la feature
   n'est pas terminée).
2. Cocher les tâches terminées dans
   `desktop/sensor-relay/docs/P15-windows-port.md` et committer ce changement.
3. Compte rendu court : décisions prises, écarts avec le spec, points ouverts
   (dont ce qui reste à vérifier sur une machine Windows réelle), « À corriger
   côté backend ».
