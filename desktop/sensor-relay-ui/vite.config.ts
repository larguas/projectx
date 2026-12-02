import { defineConfig } from "vitest/config";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

// L'UI est servie par le daemon sous /ui/ (P12) : base correspondante.
export default defineConfig({
  base: "/ui/",
  plugins: [react(), tailwindcss()],
  build: { outDir: "dist" },
  server: {
    proxy: {
      // En dev, l'API locale est servie par le daemon (make run-fake).
      "/ui": "http://127.0.0.1:8400",
      "/v1": "http://127.0.0.1:8400",
    },
  },
  test: {
    environment: "jsdom",
    globals: true,
    setupFiles: ["./src/test/setup.ts"],
    // Les specs Playwright (e2e/) tournent via `npx playwright test`, pas Vitest.
    include: ["src/**/*.{test,spec}.{ts,tsx}"],
    // Node 22+ expose un `localStorage` natif expérimental qui masque celui de
    // jsdom ; voir src/test/setup.ts pour le remède.
  },
});
