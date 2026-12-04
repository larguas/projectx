# Makefile du module PC (sensor-relay) — cibles documentées dans AGENTS.md.
# À exécuter depuis desktop/sensor-relay/.

UI_DIR := ../sensor-relay-ui
SHELL_DIR := ../sensor-relay-shell

# Cargo (formula brew keg-only) sur PATH si absent — requis pour `cargo`/`tauri`.
ifeq ($(shell command -v cargo 2>/dev/null),)
KEG_CARGO := $(shell brew --prefix rustup 2>/dev/null)
ifneq ($(KEG_CARGO),)
export PATH := $(KEG_CARGO)/bin:$(PATH)
endif
endif

.PHONY: help build check test ui-check shell-check build-ui run doctor version \
        shell-dev bundle

help: ## Affiche cette aide
	@grep -E '^[a-zA-Z_-]+:.*## ' $(MAKEFILE_LIST) | awk 'BEGIN {FS = ":.*?## "}; {printf "\033[36m%-15s\033[0m %s\n", $$1, $$2}'

build: ## compile le daemon (debug)
	cargo build --locked

test: ## tests Rust (cargo test)
	cargo test --locked

check: build test ui-check shell-check ## vérification complète (cargo + UI + coque Tauri)

ui-check: ## lint + tests de l'UI embarquée (P12 ; nécessite node/npm)
	cd $(UI_DIR) && npm run lint && npm test

shell-check: ## vérification coque Tauri (P17) : tsc + lint + vitest + cargo test (sidecar Rust)
	cd $(SHELL_DIR) && npm install && npx tsc --noEmit && npm run lint && npx vitest run
	cd $(SHELL_DIR)/src-tauri && cargo test

build-ui: ## build de l'UI embarquée (React+Vite) + copie dans static/ (servie par le daemon en dev sous /ui/)
	cd $(UI_DIR) && npm run build
	mkdir -p static
	rm -rf static/assets static/index.html static/favicon.ico
	cp -r $(UI_DIR)/dist/. static/
	@echo "UI copiée dans static/ (servie sous /ui/ par le daemon en mode dev uniquement)."

run: ## daemon (debug, adaptateur myoware BLE ; SENSOR_RELAY_* pour la config)
	cargo run --locked -- daemon

doctor: ## diagnostic de l'installation (code 0 si OK)
	cargo run --locked -- doctor

version: ## version du module
	cargo run --locked -- version

shell-dev: ## coque Tauri en dev (sidecar Rust cargo + tauri dev ; nécessite node/npm et Rust)
	bash packaging/build_sidecar_macos.sh
	cd $(SHELL_DIR) && npx tauri dev

bundle: ## artefact macOS P17 (UI → sidecar → Tauri → .app + .dmg ; signature/notarisation hors périmètre)
	bash packaging/build_tauri_macos.sh
