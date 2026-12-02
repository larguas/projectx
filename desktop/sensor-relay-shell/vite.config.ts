import { defineConfig } from "vitest/config";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

// P17 — l'UI est embarquée comme assets statiques de la coque Tauri :
// base relative (jamais "/ui/"), pas de proxy de développement.
export default defineConfig({
  base: "./",
  plugins: [react(), tailwindcss()],
  build: { outDir: "dist" },
  test: {
    environment: "jsdom",
    globals: true,
    setupFiles: ["./src/test/setup.ts"],
    include: ["src/**/*.{test,spec}.{ts,tsx}"],
    // Node 22+ expose un `localStorage` natif expérimental qui masque celui de
    // jsdom ; voir src/test/setup.ts pour le remède.
  },
});
