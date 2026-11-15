# F01 — Socle du frontend

## Objectif
Un projet React + TypeScript qui démarre, avec lint, tests, client d'API généré depuis le schéma du backend, Makefile et CI.

## Périmètre
Projet Vite, outillage, structure de dossiers, i18n de base, client d'API typé, tests de base, CI.

## Hors périmètre
Design system (F03), démarrage du backend (F02), pages.

## Tâches

### Projet
- [ ] Créer `frontend/` avec Vite + React + TypeScript strict, pnpm (`corepack enable`), alias `@/` → `src/`.
- [ ] Dépendances : `react-router`, `@tanstack/react-query`, `zustand`, `react-hook-form`, `zod`, `@hookform/resolvers`, `i18next`, `react-i18next`, `openapi-fetch`, `lucide-react`, `clsx`, `tailwind-merge`.
- [ ] Dev : `openapi-typescript`, `vitest`, `@testing-library/react`, `@testing-library/user-event`, `@testing-library/jest-dom`, `jsdom`, `msw`, `@playwright/test`, `eslint` (config plate + `typescript-eslint`, `react-hooks`, `jsx-a11y`), `prettier`.
- [ ] Tailwind CSS v4 et initialisation de shadcn/ui (composants ajoutés au fil des features ; personnalisation en F03).
- [ ] Arborescence de `AGENTS.md` (dossiers avec `index` ou `.gitkeep`).

### Client d'API
- [ ] `make api-client` : `openapi-typescript ../backend/openapi.yaml -o src/api/schema.d.ts`.
- [ ] `src/api/client.ts` : client `openapi-fetch` (base `/api`), point d'extension pour les intercepteurs d'authentification (F05) et un type `ApiError` tenant compte du format d'erreur unique du backend (`ErrorResponse`).
- [ ] `src/api/queryKeys.ts` (fabrique de clés) et `QueryClient` configuré (réessais raisonnables, pas de réessai sur `4xx`).
- [ ] `make api-client-check` : échoue si `schema.d.ts` diffère du schéma régénéré.

### Application minimale
- [ ] `main.tsx`, `router.tsx` (page d'accueil provisoire + 404), `QueryClientProvider`, i18n (`fr` par défaut, `en`, détection de langue, aucun texte en dur).
- [ ] Variables d'environnement : `.env.example` (`VITE_APP_NAME`, `VITE_API_BASE_URL=/api`, `VITE_WS_BASE_URL=/ws`), accès typé via `src/lib/env.ts`.

### Outillage et CI
- [ ] `Makefile` avec les cibles de `AGENTS.md` (`dev-bg`, `dev-stop`, `dev-logs`, `demo-data` en stubs « implémenté en F02 »), `make help`.
- [ ] Config ESLint, Prettier, `tsconfig` strict, Vitest (jsdom, setup RTL + MSW), Playwright (config, un test de fumée).
- [ ] GitHub Actions `frontend-ci.yml` : filtre de chemins `frontend/**` et `backend/openapi.yaml`, `pnpm install --frozen-lockfile`, `make check`.
- [ ] `.gitignore` (dont `.dev/`), `.editorconfig`, `README.md` court.

## Tests
- Rendu de l'application (smoke test), 404, changement de langue.
- Le client d'API compile avec les types générés (un appel typé de test sur `health`).
- `ApiError` : mappage du format d'erreur du backend.

## Critères d'acceptation
- `make install && make dev` affiche une page de départ.
- `make api-client` puis `make api-client-check` passent ; modifier le schéma sans régénérer fait échouer le contrôle.
- `make check` passe en local et en CI.
