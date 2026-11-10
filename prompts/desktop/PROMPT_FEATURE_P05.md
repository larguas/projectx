Tu continues le développement de la plateforme EMG, module PC (sensor-relay) :
agent asyncio Python 3.12 géré par uv, dans `desktop/sensor-relay/`. Les features
P01 à P04 sont terminées et commitées ; le repo est propre et `make check` passe
depuis `desktop/sensor-relay/`. Si une feature précédente a laissé des tâches non
cochées (en attente de backend ou de matériel), ne pas les traiter ici.

Ta tâche : implémenter la feature P05 — Outbox SQLite, stockage local temporaire —
en suivant strictement `desktop/sensor-relay/docs/P05-storage-outbox.md`. Une
session = une feature.

Avant de coder, lis dans cet ordre :
1. `desktop/sensor-relay/AGENTS.md` — conventions du module (écrire avant
   d'envoyer, pas d'appel bloquant dans la boucle asyncio, spool dans le dossier
   utilisateur)
2. `desktop/sensor-relay/docs/00-index.md` — section « Décisions d'architecture »
   (notamment n°4 : outbox SQLite, séquences persistées dans la même transaction
   que le bloc, reprise exacte après crash ; n°12 : confidentialité du spool)
3. `desktop/sensor-relay/docs/P05-storage-outbox.md` — objectif, périmètre, hors
   périmètre, interfaces/modules, tâches, tests, critères d'acceptation

Points d'attention :
- Remplacer le `InMemorySequenceStore` de P02 par le store SQLite persistant, via
  l'ABC `SequenceStore` existant (le reste du code ne change pas).
- Écrire avant d'envoyer (décision n°4) : un bloc est persisté dans l'outbox
  avant tout envoi ; le numéro de séquence est persisté dans la même transaction
  que le bloc ; un bloc n'est supprimé qu'après accusé et vérification de fin de
  séance. La reprise après crash doit être exacte (pas de perte, pas de doublon).
- Pas d'appel bloquant dans la boucle asyncio : tout accès SQLite passe par un
  exécuteur/thread.
- Spool dans le dossier utilisateur via `platformdirs` (aucun chemin en dur) ;
  purge après vérification de fin de séance (décision n°12).

Règles de travail :
- Uniquement P05, dans l'ordre des tâches du doc. Ne pas déborder sur les
  features suivantes, même si c'est tentant.
- Tests écrits en même temps que le code (pytest + marqueurs selon AGENTS.md) ;
  prévoir au minimum un test de reprise après crash simulé.
- Ne jamais modifier `backend/` ni `shared/protocol/` : tout écart découvert va
  dans la section « À corriger côté backend » du compte rendu.
- Commits petits, Conventional Commits (`feat(agent): ...`), un commit par tâche
  ou groupe de tâches cohérent.

En fin de session :
1. `make check` doit passer depuis `desktop/sensor-relay/` (sinon la feature
   n'est pas terminée).
2. Cocher les tâches terminées dans `desktop/sensor-relay/docs/P05-storage-outbox.md`
   et committer ce changement.
3. Compte rendu court : décisions prises, écarts avec le spec, points ouverts,
   « À corriger côté backend ».
