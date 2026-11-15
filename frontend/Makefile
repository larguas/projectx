# Cibles du frontend — voir AGENTS.md (section « Commandes »).

.DEFAULT_GOAL := help

.PHONY: help install dev dev-bg dev-stop dev-logs dev-status demo-data smoke \
        api-client api-client-check test test-cov e2e \
        lint format format-check typecheck build preview check

DEV_STACK := bash scripts/development/dev-stack.sh

help: ## Affiche cette aide
	@grep -E '^[a-zA-Z0-9_-]+:.*?## .*$$' $(MAKEFILE_LIST) | awk 'BEGIN {FS = ":.*?## "}; {printf "\033[36m%-20s\033[0m %s\n", $$1, $$2}'

install: ## Installe les dépendances (pnpm)
	pnpm install

dev: ## Sert l'application en développement (avant-plan)
	pnpm dev

dev-bg: ## Démarre Postgres/Redis + API + worker + Vite en arrière-plan (idempotent)
	$(DEV_STACK) start

dev-stop: ## Arrête la pile de développement (conteneurs : dev-stop ALL=1)
	$(DEV_STACK) stop $(if $(ALL),all,)

dev-logs: ## Suit les logs de la pile de développement (Ctrl-C pour quitter)
	$(DEV_STACK) logs

dev-status: ## État de la pile de développement
	$(DEV_STACK) status

demo-data: ## Crée les comptes et données de démonstration (API publique, idempotent)
	cd ../backend && uv run python ../frontend/scripts/development/seed_demo.py

smoke: ## Fumée : GET /api/v1/health/ via le proxy Vite répond 200
	@code=$$(curl -fsS -o /dev/null -w '%{http_code}' http://127.0.0.1:5173/api/v1/health/ || true); \
	if [ "$$code" = "200" ]; then \
		echo "smoke : OK — GET /api/v1/health/ répond 200 via le proxy Vite."; \
	else \
		echo "smoke : ÉCHEC — HTTP $$code (la pile est-elle démarrée ? make dev-bg)" >&2; \
		exit 1; \
	fi

api-client: ## Régénère le client d'API depuis backend/openapi.yaml
	pnpm api-client

api-client-check: ## Échoue si le client généré diffère du schéma
	@mkdir -p .dev
	pnpm exec openapi-typescript ../backend/openapi.yaml -o .dev/schema.check.d.ts
	@if ! diff -u src/api/schema.d.ts .dev/schema.check.d.ts; then \
		echo "ERREUR : src/api/schema.d.ts ne correspond plus à backend/openapi.yaml. Lancez 'make api-client'." >&2; \
		exit 1; \
	fi
	rm -f .dev/schema.check.d.ts

test: ## Tests unitaires (Vitest + RTL + MSW)
	pnpm test

test-cov: ## Tests unitaires avec couverture
	pnpm test:cov

e2e: ## Tests E2E (Playwright) contre la pile de dev (webServer = make dev-bg)
	pnpm e2e

lint: ## ESLint
	pnpm lint

format: ## Formate le code (Prettier)
	pnpm format

format-check: ## Vérifie le formatage (Prettier)
	pnpm format:check

typecheck: ## Vérification des types (tsc --noEmit)
	pnpm typecheck

build: ## Build de production
	pnpm build

preview: ## Aperçu du build de production
	pnpm preview

check: lint format-check typecheck api-client-check test build ## Contrôle complet
	@echo "make check : OK"
