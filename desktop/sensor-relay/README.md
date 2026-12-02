# sensor-relay — agent PC (`emg-agent`)

Module PC du projet : collecte les données des capteurs EMG et les relaie vers le
backend. Cœur headless asyncio + API de contrôle locale ; la CLI est un client de
ce cœur. macOS et Windows 10/11 supportés (P15).

Consignes de développement : [`docs/00-index.md`](docs/00-index.md) et
`docs/P01-bootstrap.md` … `docs/P15-windows-port.md`. Conventions :
[`AGENTS.md`](AGENTS.md).

## Installation

Chemin principal : **`.dmg` glisser-déposer** (macOS) ou **installateur signé**
(Windows), publiés dans les GitHub Releases (`agent-v<version>`). Guide complet,
y compris la version développeur `uv` : [`INSTALL.md`](INSTALL.md).

Version développeur — prérequis : [uv](https://docs.astral.sh/uv/) et Python 3.12.

```bash
make install        # uv sync (venv local .venv)
emg-agent doctor    # vérifie l'installation (chemins, config, dépendances optionnelles)
```

## Commandes

| Commande | Rôle |
|---|---|
| `make install` | `uv sync` |
| `make run` | `emg-agent daemon` (implémenté en P09) |
| `make run-fake` | daemon avec capteur simulé + faux backend (P08/P09) |
| `make fake-backend` | lance le faux backend local (P07) |
| `make test` / `make test-cov` | pytest (sans hardware/integration/soak) |
| `make test-hw` | tests avec le vrai capteur |
| `make integration` | tests contre le vrai backend |
| `make soak` | tests de robustesse longs |
| `make lint` / `make format` / `make typecheck` | ruff, ruff format, mypy |
| `make check` | lint + format --check + typecheck + tests |
| `make sync-protocol` | copie `shared/protocol/block.schema.json` dans le package |
| `make bundle` | artefact macOS **P17** (coque Tauri) : UI → sidecar → `.app` + `.dmg` (non signé/notarisé ; signature/notarisation hors périmètre) |
| `make shell-check` | coque Tauri : tsc + lint + vitest + cargo test |
| `make shell-dev` | coque Tauri en dev (sidecar PyInstaller + `tauri dev`) |
| `make build-macos` | `.app` + DMG : `build-macos`, `sign`, `notarize`, `dmg` (P14, pipeline legacy) |
| `make build-windows` | `emg-agent/` PyInstaller onedir ; `sign-windows` (signtool), `installer-windows` (Inno Setup) (P15) |

## Configuration

Variables d'environnement préfixées `EMGAGENT_` et/ou fichier TOML
`config.toml` dans le dossier de configuration utilisateur (voir
`emg-agent doctor` pour l'emplacement). Exemple :

```bash
export EMGAGENT_API_BASE_URL=http://localhost:8000
```

Champs : `api_base_url`, `web_base_url`, `block_duration_ms`, `spool_max_mb`,
`log_level`, `control_port`.

## État

P01–P15 livrées : socle (projet uv, config, chemins, logs structurés masqués,
couche `platform/`), authentification « device code » + trousseau OS, client API
+ outbox SQLite (écriture avant envoi), orchestration de séance, API locale de
contrôle (FastAPI sur 127.0.0.1) + CLI/daemon, adaptateurs BLE (`bleak`) et
série USB (pyserial, encadrement pur), UI locale embarquée + barre système
(macOS `rumps` / Windows `pystray`), surveillance/diagnostics/robustesse,
packaging signé **macOS** (`.app` + DMG, P14) et **Windows** (PyInstaller +
installateur Inno Setup, P15). P17/P18 — **coque Tauri native** (`desktop/sensor-relay-shell/`) :
fenêtre native + barre système + notifications + wizard de premier lancement, daemon en
sidecar PyInstaller (`/ui/` servi par le daemon en dev uniquement). CI : macOS + Ubuntu + Windows.

Compte rendu détaillé par feature : [`../../prompts/desktop/PROGRESSION.md`](../../prompts/desktop/PROGRESSION.md).
