# F11 — Analyse d'une séance : indicateurs, qualité, traçabilité

## Objectif
Afficher les résultats d'analyse d'une séance de façon claire, avec leurs limites et la possibilité de les retraiter.

## Pré-requis backend
Feature 09 : `sessions/{id}/analytics/` (dernier run ou `?run=`), `analytics/runs/` (liste, relance), `analytics/{id}`.

## Périmètre
Onglet « Analyse » du détail d'une séance : cartes d'indicateurs, tableau, qualité, runs, traçabilité, retraitement.

## Hors périmètre
Visualiseur de signaux (F12), comparaisons (F14), insights (F15).

## Contenu de l'onglet
- **En-tête d'état** : état du run (`pending/running/succeeded/failed`), message d'erreur lisible en cas d'échec.
- **Cartes par canal/muscle** (nom du muscle et côté, pas l'identifiant technique) : RMS, MAV, iEMG, Peak, Mean/Median Frequency, Zero Crossing, Waveform Length, durée et rapport d'activation, nombre de répétitions. Unités visibles. Style « activity » (inspiré des anneaux Apple Watch) : pastille d'accent + libellé en majuscules espacées, grande valeur, teinte par métrique issue de la palette catégorielle (`--chart-1..8`, tokens), et anneau de progression (`ActivityRing`) uniquement pour les échelles bornées 0–100 (rapport d'activation, valeur normalisée en % MVC) — une métrique non bornée n'a pas d'anneau trompeur. Survol : légère élévation + ombre.
- **Valeurs en % MVC** : affichées **uniquement si le backend les fournit** ; sinon mention « pas de calibration applicable » (caveat `no_applicable_calibration`).
- **Tableau détaillé** des indicateurs (tri, export CSV de ce qui est affiché).
- **Qualité du signal** : rapport (score, alertes, plages problématiques) en langage clair. Le score /100 est aussi porté par un anneau d'activité (`ActivityRing`, teinte sémantique du niveau : succès/avertissement/destruction).
- **Réserves** : `CaveatList` toujours visible en haut (placement non déclaré, calibration absente, qualité…).
- **Historique des runs** : sélecteur (dernier réussi, runs précédents, run épinglé), version d'algorithme, date, déclencheur.
- **Traçabilité** (panneau latéral) : version de l'algorithme, paramètres de filtrage, fréquence d'échantillonnage, modèle de capteur, calibration, placement, version du protocole, date de traitement.
- **Retraiter** : formulaire de paramètres (valeurs par défaut du backend, validation Zod), lancement d'un nouveau run (les anciens sont conservés), suivi de l'état (interrogation régulière ; temps réel en F18).

## Tâches
- [x] Hooks de requêtes (run courant, liste des runs, relance) et clés de requêtes.
- [x] Composants : `MetricCard`, `MetricsTable`, `QualityPanel`, `RunSelector`, `ProvenanceDrawer`, `ReprocessDialog`.
- [x] Formatage cohérent (unités, arrondis, i18n des noms d'indicateurs avec courte explication au survol).
- [x] Libellés de fatigue/fréquence médiane présentés comme indicateurs indirects.
- [x] États : analyse en cours (squelettes + progression), échec, séance sans données.
- [x] Captures Playwright.
- [x] Restyle visuel « activity » (09/12/2026) : cartes d'indicateurs à accent par métrique (palette `--chart-1..8`), grande valeur, anneau `ActivityRing` (nouveau composant partagé) pour les métriques bornées 0–100 et le score de qualité ; hover lift. Captures 1440 px + 390 px, clair/sombre.
- [x] **Analyse du temps (bloc 1)** : `SessionTimeSection` (variant `full`) montée dans l'onglet Analyse — branches `no_run` (le cas clé : séances guidées **sans capteur**, où l'analyse capteur n'existe pas) et run réussi ; KPIs + travail/repos + réel vs cible + **repos prescrit vs pris** + **rythme de séance** (indicateur indirect de fatigue, mention obligatoire). Données `segments`/totaux temps du récapitulatif (`GET …/workout-summary/`), backend autorité (écarts, tolérance ±15 s). Captures `session-time-analytics-*` desktop/mobile × clair/sombre. Voir `F10-sessions.md` (« Compte rendu — analyse du temps »).

> **État au 21/11/2026** : l'onglet « Analyse » est entièrement branché sur le client généré (run courant avec suivi par interrogation régulière, historique des runs, retraitement avec bascule sur le nouveau run). Aucune séance de démonstration n'a de run d'analyse — le simulateur (F07/F08) n'est pas implémenté : les états avec données sont couverts par les fixtures MSW `// MOCK(backend-09)` (voir `MOCKS.md`) et l'E2E contre le vrai backend vérifie l'état vide honnête (`e2e/f11-analytics.spec.ts`, captures desktop/mobile × clair/sombre, axe sans violation).
>
> **Corrections backend F11 intégrées (21/11/2026)** : `GET /analytics/` renvoie désormais `SessionAnalytics` (run + `caveats` à la racine, déclaré au schéma) — alias ajouté dans `types.ts`, cast hors schéma supprimé de `mapping.ts` (`toAnalysisView` reçoit un `SessionAnalytics`). L'épinglage des runs est routé côté backend (`POST`/`DELETE …/runs/{run_id}/pin/`) mais **non branché** dans l'UI : le sélecteur d'historique F11 est en lecture seule, aucune action d'épingle n'est demandée par cette feature — à exposer dans `analyticsApi.ts` si un écran pilote l'épingle.

## Tests
- Run réussi, en cours, échoué ; run précédent sélectionné ; run épinglé.
- % MVC présent/absent selon la réponse du backend.
- Retraitement : nouveau run créé, ancien conservé, validation des paramètres.
- Réserves affichées pour une séance sans placement ; unités et noms de muscles corrects.
- **E2E contre le vrai backend** sur une séance de démonstration analysée.

## Critères d'acceptation
- Une séance simulée affiche ses indicateurs par muscle avec traçabilité et réserves.
- `make check` passe.

## Note — séances guidées sans capteur (bloc 1, 27/12/2026)

Une séance guidée terminée **sans capteur** déclenche à la complétion un run
d'analyse qui échoue côté worker (« Aucun fichier brut consolidé pour cette
séance »). Comportement observé, **préexistant** : le bandeau de page affiche
« Échec de l'analyse » (statut du dernier run, F18) — cosmétique pour le
runner. Côté onglet Analyse, `GET /sessions/{id}/analytics/` ne renvoie comme
« run courant » que le **run réussi le plus récent** (ou épinglé) : le run
échoué n'y est jamais renvoyé, la séance reste donc sur l'état `no_run` —
c'est précisément la branche où l'analyse du temps (journaux de séries guidées,
indépendante du run capteur) est montée. Les branches `pending` / `running` /
`failed` (run épinglé ou précis) restent inchangées : l'analyse du temps n'y
est pas affichée (cas rare, hors périmètre du bloc 1).

Suggestion (non bloquante) : court-circuiter le déclenchement de l'analyse
côté serveur quand la séance n'a aucun appareil déclaré — le worker échoue
aujourd'hui pour rien et le bandeau de page affiche un échec qui n'a pas lieu
d'être.
