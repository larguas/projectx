.DEFAULT_GOAL := help

UV ?= uv
DOCKER ?= docker
COMPOSE_FILE ?= ../docker-compose.yml
SIMDIR := ../scripts/data_simulator
RUNS ?= 4
DURATION ?= 30

.PHONY: help install run migrate makemigrations worker beat test test-cov lint format \
        check shell superuser seed schema schema-check simulate loadtest reprocess \
        up down library-images

help: ## Affiche cette aide
	@awk 'BEGIN {FS = ":.*##"} /^[a-zA-Z0-9_-]+:.*?##/ {printf "  \033[36m%-18s\033[0m %s\n", $$1, $$2}' $(MAKEFILE_LIST)

install: ## Installe les dépendances (uv sync, groupe dev inclus)
	$(UV) sync --all-groups

run: ## Démarre le serveur de développement Django
	$(UV) run python manage.py runserver 0.0.0.0:8000

migrate: ## Applique les migrations
	$(UV) run python manage.py migrate

makemigrations: ## Crée des migrations (option : make makemigrations APP=accounts)
	$(UV) run python manage.py makemigrations $(if $(APP),$(APP))

worker: ## Démarre un worker Celery
	$(UV) run celery -A config worker --loglevel=info

beat: ## Démarre celery-beat (tâches périodiques — feature 15 : rappels de pesée)
	$(UV) run celery -A config beat --loglevel=info

test: ## Lance la suite de tests (pytest)
	$(UV) run pytest

test-cov: ## Tests avec mesure de couverture
	$(UV) run pytest --cov --cov-report=term-missing

lint: ## Ruff check
	$(UV) run ruff check .

format: ## Formate le code (ruff format + correctifs automatiques)
	$(UV) run ruff format .
	$(UV) run ruff check --fix .

check: ## Lint + format + check Django + schéma OpenAPI + tests
	$(MAKE) lint
	$(UV) run ruff format --check .
	$(UV) run python manage.py check
	$(MAKE) schema-check
	$(UV) run pytest

shell: ## Ouvre un shell Django
	$(UV) run python manage.py shell

superuser: ## Crée un superutilisateur
	$(UV) run python manage.py createsuperuser

seed: ## Seed de données démo (env de test : utilisateurs, profils, partages, plans)
	$(UV) run python manage.py seed_demo_data

library-images: ## Télécharge et extrait les illustrations RepDB (1231 fichiers) — jamais embarquées dans le repo
	$(UV) run python manage.py sync_library_images

schema: ## Génère le schéma OpenAPI (openapi.yaml, à committer)
	$(UV) run python manage.py spectacular --file openapi.yaml --validate

schema-check: ## Échoue si le schéma committé diffère du schéma généré
	$(UV) run python manage.py spectacular --file .openapi-check.yaml --validate
	@if diff -u openapi.yaml .openapi-check.yaml > /dev/null; then \
		rm -f .openapi-check.yaml; \
	else \
		echo "Erreur : openapi.yaml est en dérive par rapport au schéma généré."; \
		echo "Relancez 'make schema' et commitez le résultat."; \
		exit 1; \
	fi

simulate: ## Simulateur de données (feature 07) — ex : make simulate ARGS="--duration 60 --encoding gzip"
	cd $(SIMDIR) && $(UV) run python -m simulator.simulate $(ARGS)

loadtest: ## Test de charge : N simulateurs parallèles + rapport numérique (feature 07) — ex : make loadtest RUNS=4 DURATION=30 EXTRA="--encoding gzip"
	cd $(SIMDIR) && $(UV) run python -m simulator.aggregate --runs $(RUNS) --duration $(DURATION) $(EXTRA)

reprocess: ## Retraitement en masse (feature 09) — ex : make reprocess ARGS="--algorithm-version-below 1.2.0"
	$(UV) run python manage.py reprocess $(ARGS)

up: ## Démarre Postgres + Redis (docker compose, racine du repo)
	$(DOCKER) compose -f $(COMPOSE_FILE) up -d --wait

down: ## Arrête Postgres + Redis (docker compose)
	$(DOCKER) compose -f $(COMPOSE_FILE) down
