import { defineConfig } from '@playwright/test'

export default defineConfig({
  testDir: './e2e',
  timeout: 30_000,
  use: {
    baseURL: 'http://127.0.0.1:5173',
    // Langue de navigation par défaut : la détection i18n suit ce réglage.
    locale: 'fr-FR',
    trace: 'on-first-retry',
  },
  webServer: {
    // F02 : la pile complète (Postgres/Redis + API + worker + Vite) est orchestrée
    // par `make dev-bg` (idempotent). Le script quitte après le contrôle de santé ;
    // les services restent en arrière-plan — Playwright ne fait rien d'autre que
    // vérifier l'URL, et n'arrête rien à la fin (arrêt : `make dev-stop`).
    command: 'make dev-bg',
    url: 'http://127.0.0.1:5173',
    reuseExistingServer: !process.env.CI,
    // Premier démarrage en CI : pull des images + migrations + santé de l'API.
    timeout: 180_000,
  },
})
