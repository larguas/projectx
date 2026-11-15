# Mocks (fixtures MSW)

Fixtures qui remplacent une feature backend **pas encore prête**. À retirer dès que le backend est disponible ; ne jamais présenter un mock comme une donnée réelle.

Règle : chaque fixture est marquée `// MOCK(backend-NN)` dans le code et listée ci-dessous. Depuis la F02, les tests s'appuient par défaut sur le vrai backend (`make dev-bg`) ; les fixtures MSW ne servent qu'à couvrir des états (erreurs, permissions) ou des endpoints absents du contrat.

| Fixture | Usage | Référence |
| --- | --- | --- |
| — | Aucun mock en attente au moment de la F02. Les endpoints `protocol` / simulateur / analytics (features 07–09) sont **sondés et affichés « Absents »** sur la page d'état de dev (`/_dev/status`) plutôt que mockés. | — |
