// Setup global Vitest (P12) : localStorage propre entre les tests.
import { afterEach } from "vitest";

afterEach(() => {
  localStorage.clear();
});
