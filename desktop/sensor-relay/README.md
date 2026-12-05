# sensor-relay — agent PC

Module PC du projet : collecte les données des capteurs EMG/IMU et les relaie vers le
backend. **Machine matérielle** — scan, connexion, qualité, acquisition, spool,
envoi. **Ne pilote jamais une séance** : tout le cycle de vie (création, démarrage,
pause, reprise, arrêt, annulation, sportif/placement/capteurs) est piloté par le
frontend web (backend = source de vérité, canal WebSocket `/ws/agent/`). Daemon Rust
headless + API locale de contrôle (127.0.0.1). macOS et Windows 10/11 supportés (coque
Tauri P17, `desktop/sensor-relay-shell/`).

📚 Architecture P19 : [`docs/P19-material-only-relay.md`](docs/P19-material-only-relay.md)

Consignes de développement : [`docs/00-index.md`](docs/00-index.md) et
`docs/P01-bootstrap.md` … `docs/P18-first-launch-setup.md`. Conventions :
[`AGENTS.md`](AGENTS.md).

## Installation

Chemin principal : **`.dmg` glisser-déposer** (coque Tauri, P17), publié dans les
GitHub Releases. Guide complet : [`INSTALL.md`](INSTALL.md).

Version développeur — prérequis : `cargo` (Rust ≥ 1.94 pour la coque) et Node.js.

```bash
make build        # cargo build --locked
make run          # daemon (adaptateur myoware BLE)
make doctor       # vérifie l'installation (chemins, config)
```

## Commandes

| Commande | Rôle |
|---|---|
| `make build` | `cargo build --locked` |
| `make test` | `cargo test` |
| `make check` | build + test + UI (lint + vitest) + coque Tauri (tsc/lint/vitest/cargo test) |
| `make run` | `cargo run -- daemon` |
| `make doctor` | diagnostic de l'installation |
| `make version` | version du module |
| `make build-ui` | copie l'UI React (`../sensor-relay-ui`) dans `static/` (servie en dev) |
| `make ui-check` | lint + tests de l'UI embarquée |
| `make shell-check` | coque Tauri : tsc + lint + vitest + cargo test |
| `make shell-dev` | coque Tauri en dev (sidecar Rust + `tauri dev`) |
| `make bundle` | artefact macOS **P17** (UI → sidecar Rust → Tauri → `.app` + `.dmg`) |

## Configuration

Variables d'environnement préfixées `SENSOR_RELAY_` (préfixe historique `EMGAGENT_`
accepté) et/ou fichier TOML `config.toml` dans le dossier de configuration utilisateur
(voir `sensor-relay doctor` pour l'emplacement). Exemple :

```bash
export SENSOR_RELAY_API_BASE_URL=http://localhost:8000
```

Champs : `api_base_url`, `web_base_url`, `block_duration_ms`, `spool_max_mb`,
`log_level`, `control_port`, `agent_heartbeat_ms` (battement WS, défaut 2000 ms, ≥ 250).

Variables d'environnement : `SENSOR_RELAY_API_BASE_URL`, `SENSOR_RELAY_AGENT_HEARTBEAT_MS`
(préfixe historique `EMGAGENT_` accepté). `api_base_url` n'est jamais modifié automatiquement —
c'est la source à partir de laquelle le relay construit l'URL WebSocket `wss://…/ws/agent/`.

## État

P01–P18 livrées : socle, authentification « device code » + trousseau OS, client API +
outbox SQLite (écriture avant envoi), adaptateurs BLE et série USB, surveillance/
diagnostics/robustesse, packaging **macOS Tauri** (P17).

**P19 (livrée 2026-12-05)** : le relay est devenu une machine matérielle. L'orchestration
de séance, la CLI `record`, les marqueurs et les routes `/v1/session/*` ont été supprimés.
Toute la séance est pilotée par le **frontend web** via le backend (registres de présence,
commandes WS). La coque Tauri (P17/P18) n'affiche plus que le matériel (capteurs, connexion,
acquisition, réglages, journal) — pas de sélecteur de séance.

Le daemon est en **Rust** (`src/*.rs`) ; la coque native est en TypeScript/Tauri
(`desktop/sensor-relay-shell/`). Le backend est Django (hors périmètre).

Compte rendu détaillé par feature : [`../../prompts/desktop/PROGRESSION.md`](../../prompts/desktop/PROGRESSION.md).
