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
- **Cartes par canal/muscle** (nom du muscle et côté, pas l'identifiant technique) : RMS, MAV, iEMG, Peak, Mean/Median Frequency, Zero Crossing, Waveform Length, durée et rapport d'activation, nombre de répétitions. Unités visibles.
- **Valeurs en % MVC** : affichées **uniquement si le backend les fournit** ; sinon mention « pas de calibration applicable » (caveat `no_applicable_calibration`).
- **Tableau détaillé** des indicateurs (tri, export CSV de ce qui est affiché).
- **Qualité du signal** : rapport (score, alertes, plages problématiques) en langage clair.
- **Réserves** : `CaveatList` toujours visible en haut (placement non déclaré, calibration absente, qualité…).
- **Historique des runs** : sélecteur (dernier réussi, runs précédents, run épinglé), version d'algorithme, date, déclencheur.
- **Traçabilité** (panneau latéral) : version de l'algorithme, paramètres de filtrage, fréquence d'échantillonnage, modèle de capteur, calibration, placement, version du protocole, date de traitement.
- **Retraiter** : formulaire de paramètres (valeurs par défaut du backend, validation Zod), lancement d'un nouveau run (les anciens sont conservés), suivi de l'état (interrogation régulière ; temps réel en F18).

## Tâches
- [ ] Hooks de requêtes (run courant, liste des runs, relance) et clés de requêtes.
- [ ] Composants : `MetricCard`, `MetricsTable`, `QualityPanel`, `RunSelector`, `ProvenanceDrawer`, `ReprocessDialog`.
- [ ] Formatage cohérent (unités, arrondis, i18n des noms d'indicateurs avec courte explication au survol).
- [x] Libellés de fatigue/fréquence médiane présentés comme indicateurs indirects.
- [ ] États : analyse en cours (squelettes + progression), échec, séance sans données.
- [x] Captures Playwright.

> **État au 21/11/2026** : les endpoints de la feature 09 sont désormais dans le contrat OpenAPI et répondent en local (404 tant qu'aucun run n'existe), mais aucune séance de démonstration n'a de run d'analyse — le simulateur (F07/F08) n'est pas implémenté. L'onglet « Analyse » reste un placeholder honnête (voir `MOCKS.md`), vérifié contre le vrai backend (`e2e/f11-analytics.spec.ts`). La fondation d'affichage (types provisoires, catalogue d'indicateurs, formatage, i18n fr/en) et les clés de requêtes sont prêtes dans `src/features/analytics/` ; hooks, composants et états de données seront branchés dès qu'une séance analysée sera disponible.

## Tests
- Run réussi, en cours, échoué ; run précédent sélectionné ; run épinglé.
- % MVC présent/absent selon la réponse du backend.
- Retraitement : nouveau run créé, ancien conservé, validation des paramètres.
- Réserves affichées pour une séance sans placement ; unités et noms de muscles corrects.
- **E2E contre le vrai backend** sur une séance de démonstration analysée.

## Critères d'acceptation
- Une séance simulée affiche ses indicateurs par muscle avec traçabilité et réserves.
- `make check` passe.
