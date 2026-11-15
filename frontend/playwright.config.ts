import { defineConfig } from '@playwright/test'

export default defineConfig({
  testDir: './e2e',
  timeout: 30_000,
  use: {
    baseURL: 'http://localhost:4173',
    // Langue de navigation par défaut : la détection i18n suit ce réglage.
    locale: 'fr-FR',
    trace: 'on-first-retry',
  },
  webServer: {
    // F01 : pas encore de backend — le smoke test tourne sur l'aperçu du build de production.
    // F02 : remplacé par la pile de dev (make dev-bg).
    command: 'pnpm preview --port 4173 --strictPort',
    url: 'http://localhost:4173',
    reuseExistingServer: !process.env.CI,
    timeout: 60_000,
  },
})
