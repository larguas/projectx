# Cibles du frontend — voir AGENTS.md (section « Commandes »).

.DEFAULT_GOAL := help

.PHONY: help install dev dev-bg dev-stop dev-logs demo-data \
        api-client api-client-check test test-cov e2e \
        lint format format-check typecheck build preview check

help: ## Affiche cette aide
	@grep -E '^[a-zA-Z0-9_-]+:.*?## .*$$' $(MAKEFILE_LIST) | awk 'BEGIN {FS = ":.*?## "}; {printf "\033[36m%-20s\033[0m %s\n", $$1, $$2}'

install: ## Installe les dépendances (pnpm)
	pnpm install

dev: ## Sert l'application en développement (avant-plan)
	pnpm dev

dev-bg: ## Démarre backend + worker + Vite en arrière-plan (implémenté en F02)
	@echo "Cible implémentée en F02."

dev-stop: ## Arrête la pile de développement (implémenté en F02)
	@echo "Cible implémentée en F02."

dev-logs: ## Suit les logs de la pile de développement (implémenté en F02)
	@echo "Cible implémentée en F02."

demo-data: ## Crée utilisateurs et séances de démonstration (implémenté en F02)
	@echo "Cible implémentée en F02."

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

e2e: build ## Tests E2E (Playwright) — F01 : aperçu du build ; F02 : pile de dev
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
