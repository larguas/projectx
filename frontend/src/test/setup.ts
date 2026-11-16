import './reset-language'
import '@testing-library/jest-dom/vitest'
import '@/i18n'
import { cleanup } from '@testing-library/react'
import { afterEach, afterAll } from 'vitest'
import { server } from './server'

// jsdom n'implémente pas ResizeObserver ; certains composants Radix
// (popovers, selects…) l'utilisent via @radix-ui/react-use-size.
// Stub inerte : les dimensions restent 0×0 sous jsdom, ce qui suffit aux tests.
const globalWithRO = globalThis as typeof globalThis & { ResizeObserver?: unknown }
if (typeof window !== 'undefined' && typeof globalWithRO.ResizeObserver === 'undefined') {
  class ResizeObserverStub {
    observe(): void {}
    unobserve(): void {}
    disconnect(): void {}
  }
  globalWithRO.ResizeObserver = ResizeObserverStub
}

// jsdom n'implémente pas la capture de pointeur ; le trigger du Select Radix
// appelle hasPointerCapture/releasePointerCapture sur pointer-down.
if (typeof window !== 'undefined') {
  Element.prototype.hasPointerCapture = () => false
  Element.prototype.releasePointerCapture = () => {}
  // jsdom n'implémente pas scrollIntoView ; le Select Radix y recourt pour
  // centrer l'option sélectionnée. Un stub inerte suffit aux tests.
  Element.prototype.scrollIntoView = () => {}
}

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
