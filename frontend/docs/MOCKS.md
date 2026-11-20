# Mocks (fixtures MSW)

Fixtures qui remplacent une feature backend **pas encore prête**. À retirer dès que le backend est disponible ; ne jamais présenter un mock comme une donnée réelle.

Règle : chaque fixture est marquée `// MOCK(backend-NN)` dans le code et listée ci-dessous. Depuis la F02, les tests s'appuient par défaut sur le vrai backend (`make dev-bg`) ; les fixtures MSW ne servent qu'à couvrir des états (erreurs, permissions) ou des endpoints absents du contrat.

| Fixture | Usage | Référence |
| --- | --- | --- |
| — | Aucun mock en attente au moment de la F02. Les endpoints `protocol` / simulateur / analytics (features 07–09) sont **sondés et affichés « Absents »** sur la page d'état de dev (`/_dev/status`) plutôt que mockés. | — |
| Intégrité des données (F10) : onglet affiché « disponible prochainement », sans fixture | `GET /sessions/{id}/ingestion/` est **désormais dans le contrat OpenAPI** et répond en local (`{session_id, status, streams[]}` — vide tant qu'aucun bloc n'est ingéré). L'onglet reste un placeholder honnête : le branchement (vue des flux par appareil, séquences manquantes) est une tâche séparée à planifier ; aucune donnée n'est inventée. | `features/sessions/detail/IntegrityTab.tsx` |
| Analyse de séance (F11) : onglet affiché « bientôt disponible », sans fixture | Les endpoints de la feature 09 (`GET /sessions/{id}/analytics/`, `GET …/analytics/runs/`, `POST …/runs/`) sont **désormais dans le contrat OpenAPI** et répondent en local (404 tant qu'aucun run n'existe). Mais AUCUNE séance de démonstration n'a de run d'analyse : le simulateur (F07/F08) n'est pas implémenté, donc impossible d'en produire un. L'onglet reste un placeholder honnête ; le branchement complet (vue des runs, paramètres de relance) est une tâche à planifier et l'E2E « sur une séance analysée » est bloqué en amont. La fondation d'affichage (types provisoires, catalogue, formatage) est prête dans `features/analytics/`. | `features/analytics/AnalyticsTab.tsx` |
