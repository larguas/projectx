# sensor-relay — agent PC (`emg-agent`)

Module PC du projet : collecte les données des capteurs EMG et les relaie vers le
backend. Cœur headless asyncio + API de contrôle locale ; la CLI est un client de
ce cœur. macOS d'abord, Windows ensuite (P15).

Consignes de développement : [`docs/00-index.md`](docs/00-index.md) et
`docs/P01-bootstrap.md` … `docs/P15-windows-port.md`. Conventions :
[`AGENTS.md`](AGENTS.md).

## Installation

Prérequis : [uv](https://docs.astral.sh/uv/) et Python 3.12.

```bash
make install        # uv sync (venv local .venv)
emg-agent doctor    # vérifie l'installation (chemins, config, dépendances optionnelles)
```

Guide complet d'installation macOS / Windows : [`INSTALL.md`](INSTALL.md).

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
| `make build-macos` | `.app` macOS (P14) |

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

Socle (P01) : projet uv, config, chemins, logs structurés masqués, couche
`platform/`, CLI minimale (`version`, `doctor`), Makefile, CI macOS + Linux.
