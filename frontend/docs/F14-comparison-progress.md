# F14 — Comparaison, progression et équilibre

## Objectif
Comparer des séances, suivre la progression et examiner l'équilibre musculaire, **sans jamais suggérer une conclusion que les conditions de mesure ne permettent pas** (spec §8.5, §11.2).

## Pré-requis backend
Feature 09 : `athletes/{id}/comparability/?a=&b=`. Feature 12 : `athletes/{id}/progress/` (`metric`, `exercise`, `from`, `to`) et `athletes/{id}/balance/`.

## Périmètre
Comparer deux séances, courbes de progression, équilibre gauche/droite et entre groupes.

## Hors périmètre
Insights textuels et assistant (F15), suivi d'objectifs (aucun modèle backend, voir index).

## Écrans
- **Comparer** : choix de deux séances du même athlète (même exercice conseillé) → bandeau de **comparabilité** (`ComparabilityBadge` + raisons via `CaveatList`) toujours en tête. Si `comparable: false` / niveau `different` ou `unknown` : **aucune différence chiffrée** n'est affichée, seulement l'explication et ce qui permettrait de comparer.
  - Si comparable : indicateurs côte à côte, écart seulement quand le niveau le permet, courbes superposées (via F12 ou Recharts selon les données).
- **Progression** : courbes dans le temps (Recharts) par indicateur, exercice et période ; points regroupés par niveau de comparabilité (couleur/forme distinctes), séances marquées `artifact` exclues ; infobulles avec date, exercice, placement, calibration.
- **Équilibre** : vue gauche/droite et par groupes musculaires ; **toujours** accompagnée des conditions de mesure et de calibration ; sans placement détaillé + calibration MVC applicables pour les deux côtés, présenter les réserves de façon visible et **ne pas formuler de conclusion**.
- Libellés : jamais « force » ou « performance musculaire » déduite d'une amplitude ; « activité mesurée dans ces conditions ».

## Tâches
- [ ] Hooks et clés de requêtes pour comparabilité, progression, équilibre.
- [ ] Composants : `SessionPicker`, `ComparisonSummary`, `ProgressChart`, `BalanceChart`, utilisation systématique de `CaveatList`.
- [ ] Règle d'affichage centralisée (`canShowDifference(comparability)`) alimentée uniquement par la réponse du backend.
- [ ] Filtres liés à l'URL (métrique, exercice, dates) ; états vide/insuffisant (« pas assez de données »).
- [ ] Captures Playwright de chaque niveau de comparabilité (données mockées si besoin, marquées `MOCK` selon `AGENTS.md`).

## Tests
- Les cinq niveaux de comparabilité : affichage correct, absence de chiffres de différence quand non comparable.
- Progression avec séances de niveaux mélangés ; séances `artifact` exclues.
- Équilibre sans calibration : réserves visibles, aucune conclusion.
- **E2E contre le vrai backend** : deux séances de démonstration comparées.

## Critères d'acceptation
- Aucune comparaison n'est présentée sans ses réserves ; une comparaison non fiable n'affiche aucun écart chiffré.
- `make check` passe.
