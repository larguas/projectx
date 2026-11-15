import './reset-language'
import '@testing-library/jest-dom/vitest'
import '@/i18n'
import { cleanup } from '@testing-library/react'
import { afterEach, afterAll } from 'vitest'
import { server } from './server'

// `listen` au niveau module (et non dans `beforeAll`) : openapi-fetch capture
// `globalThis.fetch` à la création du client, et les tests peuvent créer leur
// client au chargement du module, avant l'exécution des hooks.
server.listen({ onUnhandledRequest: 'error' })

afterEach(() => {
  // Pas de `globals` dans la config Vitest : le nettoyage automatique de RTL
  // ne s'enregistre pas, on l'appelle explicitement.
  cleanup()
  server.resetHandlers()
  // La préférence de langue est mémorisée par l'app ; chaque test repart de `fr`.
  window.localStorage.clear()
})

afterAll(() => server.close())
