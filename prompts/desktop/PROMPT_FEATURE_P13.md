Tu continues le développement de la plateforme EMG, module PC (sensor-relay) :
agent asyncio Python 3.12 géré par uv, dans `desktop/sensor-relay/`. Les features
P01 à P12 sont terminées et commitées ; le repo est propre et `make check` passe
depuis `desktop/sensor-relay/`. Si une feature précédente a laissé des tâches non
cochées (en attente de backend ou de matériel), ne pas les traiter ici.

Ta tâche : implémenter la feature P13 — Métriques, diagnostics, tests de
robustesse — en suivant strictement
`desktop/sensor-relay/docs/P13-monitoring-robustness.md`. Une session = une
feature.

Avant de coder, lis dans cet ordre :
1. `desktop/sensor-relay/AGENTS.md` — conventions du module (confidentialité des
   logs, marqueurs de tests dont `soak`)
2. `desktop/sensor-relay/docs/00-index.md` — section « Décisions d'architecture »
   (notamment n°12 : confidentialité — logs et diagnostics sans échantillons ni
   jetons)
3. `desktop/sensor-relay/docs/P13-monitoring-robustness.md` — objectif, périmètre,
   hors périmètre, interfaces/modules, tâches, tests, critères d'acceptation

Points d'attention :
- Les logs et diagnostics ne contiennent JAMAIS d'échantillons, de jetons ni
  d'en-têtes d'autorisation (décision n°12) : ajouter un test garde-fou qui le
  vérifie si le doc l'exige.
- Les métriques/diagnostics sont exposées via l'API locale existante (P09) — pas
  de nouvelle API, pas de logique métier ajoutée au cœur.
- Tests de robustesse longs → marqueur `soak` (ignoré par défaut) ; ils doivent
  passer en CI manuelle (`make soak`) et rester reproductibles localement.
- Toute perte de données observée pendant les tests doit être comptée, journalisée
  et déclarée — un test qui « perd » des échantillons sans le signaler est un
  échec.

Règles de travail :
- Uniquement P13, dans l'ordre des tâches du doc. Ne pas déborder sur les
  features suivantes, même si c'est tentant.
- Tests écrits en même temps que le code (pytest + marqueurs selon AGENTS.md).
- Ne jamais modifier `backend/` ni `shared/protocol/` : tout écart découvert va
  dans la section « À corriger côté backend » du compte rendu.
- Commits petits, Conventional Commits (`feat(agent): ...`), un commit par tâche
  ou groupe de tâches cohérent.

En fin de session :
1. `make check` doit passer depuis `desktop/sensor-relay/` (sinon la feature
   n'est pas terminée).
2. Cocher les tâches terminées dans
   `desktop/sensor-relay/docs/P13-monitoring-robustness.md` et committer ce
   changement.
3. Compte rendu court : décisions prises, écarts avec le spec, points ouverts,
   « À corriger côté backend ».
