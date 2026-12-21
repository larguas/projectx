import './reset-language'
import '@testing-library/jest-dom/vitest'
import { initialLanguageReady } from '@/i18n'
import { cleanup } from '@testing-library/react'
import { afterEach, afterAll } from 'vitest'
import { server } from './server'

// F25 : les packs non source sont chargés à la demande — on attend celui de la
// langue épinglée par les tests (`fr`) avant tout rendu, sinon repli `en`.
await initialLanguageReady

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

// jsdom n'implémente pas `Blob.text()` ; l'aperçu d'import (F17) lit
// `file.slice(0, 65536).text()`. Repli minimal via FileReader pour les tests.
if (typeof Blob !== 'undefined' && typeof Blob.prototype.text !== 'function') {
  Blob.prototype.text = function text(this: Blob): Promise<string> {
    return new Promise((resolve, reject) => {
      const reader = new FileReader()
      reader.onload = () => resolve(String(reader.result))
      reader.onerror = () => reject(reader.error)
      reader.readAsText(this)
    })
  }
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

// jsdom n'implémente pas matchMedia ; uPlot l'appelle dès le chargement du
// module pour suivre le ratio de pixels. Le stub émule un viewport clair de
// 1280 px : les requêtes de largeur sont évaluées contre cette valeur, tout le
// reste (prefers-color-scheme…) est faux — mêmes conditions que les replis
// clairs de `useMediaQuery` et `ThemeProvider`.
if (typeof window !== 'undefined' && typeof window.matchMedia === 'undefined') {
  const TEST_VIEWPORT_PX = 1280
  window.matchMedia = (query: string) => {
    const minWidth = query.match(/\(min-width:\s*(\d+(?:\.\d+)?)px\)/)
    return {
      matches: minWidth !== null ? TEST_VIEWPORT_PX >= Number(minWidth[1]) : false,
      media: query,
      onchange: null,
      addListener: () => {},
      removeListener: () => {},
      addEventListener: () => {},
      removeEventListener: () => {},
      dispatchEvent: () => false,
    }
  }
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
