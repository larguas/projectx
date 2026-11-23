# F15 — Insights et assistant

## Objectif
Présenter les analyses avancées (muscle, mouvement, fatigue, équilibre, progression) avec leurs réserves, puis l'assistant conversationnel (optionnel, derrière un drapeau) qui répond à partir de résultats structurés.

## Pré-requis backend
Feature 12 : `sessions/{id}/insights/`, `assistant/query/` (si activé).

## Périmètre
Onglet « Insights » d'une séance, cartes d'insights, interface de l'assistant.

## Hors périmètre
Entraînement de modèles, recommandations d'entraînement non justifiées.

## Insights
- Cartes par type (`muscle`, `movement`, `fatigue`, `balance`, `progress`) : résumé lisible, **indicateur de suffisance des données**, **réserves** (`caveats` du backend) toujours visibles, version de l'analyse.
- **Fatigue** : libellé « indicateur indirect », jamais « fatigue mesurée ».
- Si les données sont insuffisantes : le dire explicitement, sans interprétation.
- Séances/plages `artifact` signalées comme exclues.

## Assistant (si `AI_ASSISTANT_ENABLED` côté backend)
- Détection de disponibilité (réponse de l'endpoint ; ne pas afficher la fonction si indisponible) — mécanisme à confirmer avec le backend.
- Conversation : champ de saisie, suggestions de questions (« Quels muscles ont été les plus sollicités ? », « Comment mon activité a-t-elle évolué ? »), choix du contexte (athlète actif, séance ou période).
- Chaque réponse affiche **sur quelles données elle s'appuie** et les **réserves/incertitudes** ; bandeau permanent : aide à la lecture des mesures, pas un avis médical.
- États : réflexion (squelette), erreur, refus (« je ne peux pas interpréter médicalement »).
- Confidentialité : l'assistant n'utilise que les données auxquelles l'utilisateur a accès ; l'interface le rappelle quand on consulte les données d'un autre sportif.

## Tâches
- [x] Hooks et composants (`InsightCard`, `DataSufficiency`, `AssistantPanel`, `AnswerSources`).
- [x] Respect des règles de libellé de `AGENTS.md` (centralisées dans les fichiers i18n).
- [x] Persistance locale minimale de la conversation en mémoire de page seulement (pas de stockage de données de santé dans le navigateur).
- [x] Captures Playwright.

## Tests
- Chaque type d'insight, données insuffisantes, réserves affichées.
- Assistant : réponse normale, refus, erreur ; absence de la fonction quand indisponible.
- Aucun texte du type « fatigue mesurée » (test de libellés dans les fichiers de traduction).

## Critères d'acceptation
- Les insights d'une séance de démonstration s'affichent avec leurs réserves ; l'assistant (si activé) cite ses sources de données.
- `make check` passe.
