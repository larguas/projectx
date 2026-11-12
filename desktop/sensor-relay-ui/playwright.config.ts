import { defineConfig } from "@playwright/test";

// E2E P12 : parcours complet (connexion → séance → arrêt → fin) contre un
// daemon réel + faux backend, tous deux lancés par `e2e/global-setup.ts`.
export default defineConfig({
  testDir: "./e2e",
  globalSetup: "./e2e/global-setup.ts",
  globalTeardown: "./e2e/global-teardown.ts",
  workers: 1,
  fullyParallel: false,
  retries: 0,
  timeout: 90_000,
  expect: { timeout: 15_000 },
  reporter: [["list"]],
  use: {
    baseURL: "http://127.0.0.1:8412",
    headless: true,
    trace: "retain-on-failure",
  },
});
