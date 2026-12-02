// Setup global Vitest (P12) : localStorage propre entre les tests.
import { afterEach } from "vitest";

// Node 22+ expose un getter natif `localStorage` (expérimental) qui renvoie
// undefined sans fichier de stockage. Vitest filtre les clés déjà présentes sur
// le global : puisque `localStorage` est déjà là, la storage de jsdom n'est
// jamais installée et les tests reçoivent `undefined`. On réinstalle explicitement
// la storage de jsdom — celle derrière document.defaultView — pour que les tests
// sentent la même sémantique que dans le navigateur.
const jsdomInstance = (globalThis as { jsdom?: { window?: { localStorage?: Storage } } }).jsdom;
if (typeof jsdomInstance?.window?.localStorage === "object" && typeof localStorage?.setItem !== "function") {
  Object.defineProperty(globalThis, "localStorage", {
    value: jsdomInstance.window.localStorage,
    configurable: true,
    writable: true,
  });
}

afterEach(() => {
  localStorage.clear();
});
