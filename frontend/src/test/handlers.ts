import { http } from 'msw'

/**
 * Handlers MSW de base, partagés par tous les tests.
 *
 * Depuis la F02, le vrai backend est disponible en local (`make dev-bg`) :
 * plus de fixture « serveur absent » ici. Chaque test déclare ses fixtures
 * via `server.use(...)` ; celles qui remplacent une feature backend pas encore
 * prête sont marquées `// MOCK(backend-NN)` et listées dans `docs/MOCKS.md`.
 */
export const handlers: ReturnType<typeof http.get>[] = []
