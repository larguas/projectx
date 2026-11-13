# Makefile du module PC (sensor-relay) — cibles documentées dans AGENTS.md.
# À exécuter depuis desktop/sensor-relay/.

UV ?= uv
UI_DIR := ../sensor-relay-ui

.PHONY: help install run run-fake fake-backend test test-cov test-hw integration \
        soak lint format typecheck check schema-check sync-protocol build-ui \
        test-ui e2e build-macos sign notarize dmg

help: ## Affiche cette aide
	@grep -E '^[a-zA-Z_-]+:.*## ' $(MAKEFILE_LIST) | awk 'BEGIN {FS = ":.*?## "}; {printf "\033[36m%-15s\033[0m %s\n", $$1, $$2}'

install: ## uv sync (dépendances runtime + groupe dev)
	$(UV) sync

run: ## emg-agent daemon (P09 — CLI/daemon complet)
	$(UV) run emg-agent daemon

run-fake: ## daemon avec capteur simulé et faux backend local (port 8100)
	$(UV) run emg-agent daemon --fake

fake-backend: ## faux backend local d'authentification (tests/fake_backend, port 8100)
	$(UV) run python -m tests.fake_backend

test: ## pytest sans hardware/integration/soak
	$(UV) run pytest

test-cov: ## pytest avec couverture
	$(UV) run pytest --cov --cov-report=term-missing

test-hw: ## tests avec le vrai capteur
	$(UV) run pytest -m hardware

integration: ## tests contre le vrai backend
	$(UV) run pytest -m integration

soak: ## tests de robustesse longs
	$(UV) run pytest -m soak

lint: ## ruff check
	$(UV) run ruff check src tests

format: ## ruff format
	$(UV) run ruff format src tests

typecheck: ## mypy strict (src + tests)
	$(UV) run mypy src tests

check: lint format-check typecheck test ui-check ## vérification complète (CI : lint + format --check + typecheck + tests + UI)

ui-check: ## lint + tests de l'UI embarquée (P12 ; nécessite node/npm)
	cd $(UI_DIR) && npm run lint && npx vitest run

format-check: ## ruff format --check (utilisé par make check / CI)
	$(UV) run ruff format --check src tests

schema-check: ## cohérence openapi-local.yaml ↔ routes de l'API locale (P09)
	$(UV) run pytest tests/test_openapi_local_p09.py -q

sync-protocol: ## copie shared/protocol/block.schema.json dans le package
	mkdir -p src/emg_agent/protocol
	cp ../../shared/protocol/block.schema.json src/emg_agent/protocol/block.schema.json
	@echo "block.schema.json copié depuis shared/protocol/ (prérequis P02)."

build-ui: ## build de l'UI embarquée (React+Vite) + copie dans src/emg_agent/ui/static/
	cd $(UI_DIR) && npm run build
	rm -rf src/emg_agent/ui/static
	mkdir -p src/emg_agent/ui/static
	cp -r $(UI_DIR)/dist/. src/emg_agent/ui/static/
	@echo "UI copiée dans src/emg_agent/ui/static/ (servie sous /ui/ par le daemon)."

test-ui: ## tests UI (Vitest + Testing Library)
	cd $(UI_DIR) && npx vitest run

e2e: ## E2E Playwright (connexion → séance → arrêt → fin ; lance faux backend + daemon, nécessite make build-ui)
	cd $(UI_DIR) && npx playwright test

build-macos: ## emg-agent.app via PyInstaller (macOS ; EMG_ARCH=arm64|x86_64)
	@bash packaging/build_macos.sh

sign: ## signature Developer ID hardened runtime (EMG_SIGN_IDENTITY)
	@bash packaging/sign_macos.sh

notarize: ## notarisation + stapler (APPLE_ID / APPLE_APP_PASSWORD / APPLE_TEAM_ID)
	@bash packaging/notarize_macos.sh

dmg: ## image disque glisser-déposer avec raccourci Applications
	@bash packaging/make_dmg.sh

build-windows: ## emg-agent/ via PyInstaller (Windows, onedir ; EMG_PRODUCT_NAME)
	powershell -NoProfile -ExecutionPolicy Bypass -File packaging/build_windows.ps1

sign-windows: ## signature du code signtool (EMG_SIGN_PFX / EMG_SIGN_PFX_PASSWORD)
	powershell -NoProfile -ExecutionPolicy Bypass -File packaging/sign_windows.ps1

installer-windows: ## installateur Inno Setup (ISCC requis, rendu sinon)
	powershell -NoProfile -ExecutionPolicy Bypass -File packaging/installer_windows.ps1
