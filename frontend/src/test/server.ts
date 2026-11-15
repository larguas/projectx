import { setupServer } from 'msw/node'
import { handlers } from './handlers'

/** Serveur MSW des tests unitaires (Node). */
export const server = setupServer(...handlers)
