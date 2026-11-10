Tu continues le développement de la plateforme EMG, module PC (sensor-relay) :
agent asyncio Python 3.12 géré par uv, dans `desktop/sensor-relay/`. Les features
P01 à P13 sont terminées et commitées ; le repo est propre et `make check` passe
depuis `desktop/sensor-relay/`. Si une feature précédente a laissé des tâches non
cochées (en attente de backend ou de matériel), ne pas les traiter ici.

Ta tâche : implémenter la feature P14 — `.app`, signature, notarisation, démarrage
auto — en suivant strictement `desktop/sensor-relay/docs/P14-packaging-macos.md`.
Une session = une feature.

Avant de coder, lis dans cet ordre :
1. `desktop/sensor-relay/AGENTS.md` — conventions du module (`make build-macos`,
   code dépendant de l'OS dans `platform/`)
2. `desktop/sensor-relay/docs/00-index.md` — section « Décisions d'architecture »
   (n°8 multi-plateforme) et section « Décisions à prendre par toi » (compte Apple
   Developer, architectures Mac : Apple Silicon d'abord, pas de universal2 garanti
   avec numpy/pyobjc)
3. `desktop/sensor-relay/docs/P14-packaging-macos.md` — objectif, périmètre, hors
   périmètre, interfaces/modules, tâches, tests, critères d'acceptation

Points d'attention :
- Feature de taille L. Si tu sens que la session va déborder, arrête-toi
  proprement : coche les tâches terminées, committe, et indique dans le compte
  rendu où tu t'es arrêté — la suite se reprendra en session suivante (« Continue
  la feature P14 : reprends aux tâches non cochées »).
- Le compte Apple Developer (99 $/an) est une décision de l'utilisateur : s'il
  n'est pas disponible, signature/notarisation = points ouverts ; TOUT le reste
  (bundling `.app`, icône, démarrage auto, `make build-macos`) doit être livré et
  testé sur la machine.
- Apple Silicon d'abord ; Intel en build séparé (pas de universal2 garanti avec
  numpy/pyobjc). Documenter la procédure de build pour chaque architecture.
- Le `.app` embarqué doit fonctionner sans environnement de développement :
  dépendances Python incluses, spool via `platformdirs`, trousseau OS pour les
  jetons — vérifier que rien ne suppose un venv ou un checkout du repo.

Règles de travail :
- Uniquement P14, dans l'ordre des tâches du doc. Ne pas déborder sur les
  features suivantes, même si c'est tentant.
- Tests écrits en même temps que le code (pytest + marqueur `macos` pour ce qui ne
  tourne que sous macOS ; auto-skip ailleurs).
- Ne jamais modifier `backend/` ni `shared/protocol/` : tout écart découvert va
  dans la section « À corriger côté backend » du compte rendu.
- Commits petits, Conventional Commits (`feat(agent): ...` ou `chore(packaging):
  ...`), un commit par tâche ou groupe de tâches cohérent.

En fin de session :
1. `make check` doit passer depuis `desktop/sensor-relay/` (sinon la feature
   n'est pas terminée).
2. Cocher les tâches terminées dans
   `desktop/sensor-relay/docs/P14-packaging-macos.md` et committer ce changement.
3. Compte rendu court : décisions prises, écarts avec le spec, points ouverts
   (dont signature/notarisation si compte Apple absent), « À corriger côté
   backend ».
