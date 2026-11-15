# Mocks (fixtures MSW)

Fixtures en attente du backend réel. À retirer dès que le backend est prêt ; ne jamais présenter un mock comme une donnée réelle.

| Fixture                                        | Usage                                                 | Référence                                    |
| ---------------------------------------------- | ----------------------------------------------------- | -------------------------------------------- |
| `GET /api/v1/health/` — `src/test/handlers.ts` | Tests unitaires F01 (appel typé + mappage `ApiError`) | MOCK(backend-01) — le serveur démarre en F02 |
