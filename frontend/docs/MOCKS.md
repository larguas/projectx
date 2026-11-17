# Mocks (fixtures MSW)

Fixtures qui remplacent une feature backend **pas encore prête**. À retirer dès que le backend est disponible ; ne jamais présenter un mock comme une donnée réelle.

Règle : chaque fixture est marquée `// MOCK(backend-NN)` dans le code et listée ci-dessous. Depuis la F02, les tests s'appuient par défaut sur le vrai backend (`make dev-bg`) ; les fixtures MSW ne servent qu'à couvrir des états (erreurs, permissions) ou des endpoints absents du contrat.

| Fixture | Usage | Référence |
| --- | --- | --- |
| — | Aucun mock en attente au moment de la F02. Les endpoints `protocol` / simulateur / analytics (features 07–09) sont **sondés et affichés « Absents »** sur la page d'état de dev (`/_dev/status`) plutôt que mockés. | — |
| Intégrité des données (F10) : onglet affiché « disponible prochainement », sans fixture | `GET /sessions/{id}/ingestion/` est **absent du contrat OpenAPI** : impossible à appeler avec le client généré (fetch manuel interdit), donc pas de mock typable. L'onglet affiche un état honnête plutôt que des données inventées ; à remplacer par la vraie vue dès que l'endpoint existe. | `features/sessions/detail/IntegrityTab.tsx` |
| Analyse de séance (F11) : onglet affiché « bientôt disponible », sans fixture | `GET /sessions/{id}/analytics/`, `GET …/analytics/runs/` et la relance (feature 09 backend) sont **absents du contrat OpenAPI** : impossibles à appeler avec le client généré, donc pas de mock typable. L'onglet affiche un état honnête plutôt que des données inventées ; la fondation d'affichage (types provisoires, catalogue, formatage) est prête dans `features/analytics/` et sera branchée dès que les endpoints existent. | `features/analytics/AnalyticsTab.tsx` |
