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
make run          # daemon (adaptateur myoware BLE — défaut ; voir « Capteurs »)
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

## Capteurs (adaptateurs)

Le démon sélectionne l'adaptateur capteur au démarrage via `--adapter` (défaut `myoware`) :

```bash
cargo run -- daemon --adapter myoware   # MyoWare 2.0 (capteur de test, temporaire)
cargo run -- daemon --adapter myox      # MyoX (capteur maison sEMG 2 canaux + IMU)
```

Chaque capteur = un profil + un parser pur (`bytes → frames`) + un transport ; le reste du
code ne connaît jamais le modèle de capteur (`AGENTS.md`).

### MyoWare 2.0 — `myoware` (existant, inchangé)

Capteur de **test** temporaire (DEV-23387). Scan par préfixe de nom `MyoWare`, 1 canal EMG
(~331 Hz, mV). Modèle catalogue `("SparkFun", "MyoWare 2.0")`, marqué `temporary=True`
(pas de numéro de série — aucun Device enregistré, P08). Code : `src/ble.rs`
(`MyowareBleAdapter`).

### MyoX — `myox` (capteur maison)

sEMG 2 canaux + IMU 6 axes (accéléro + gyro), BLE. Spécification fil figée le 2026-12-14 :
`hardware/docs/SENSOR-WIRE.md`. Code : `src/ble.rs` (`MyoxProfile`, constantes UUID) et
`src/adapters.rs` (`EmgImuBleAdapter` + codec fil). Scan par préfixe de nom `MYOX`
(`MYOX-<6 hex>`, décision D14). Lecture DIS (série/modèle/firmware) + BAS (batterie) à la
connexion ; le numéro de série DIS alimente l'enregistrement du Device (modèle **non**
temporaire). Code modèle `myox`, résolu contre le catalogue backend (« myox » ↔ « MyoX »,
comparaison normalisée P08).

UUIDs GATT (figés — SENSOR-WIRE.md §1.1) :

| Rôle | UUID |
|---|---|
| Service custom MyoX | `37129cba-cf19-43c7-b9d3-5e9447bec753` |
| `EMG_NOTIFY` (trames `EMG_RAW`) | `8a4758ac-1402-4c06-89b7-7c6b3796ec29` |
| `IMU_NOTIFY` (trames `IMU_ACC`/`IMU_GYRO`) | `0e25e2e1-8626-440c-b6ea-a55d4f8e4dec` |
| `LOG_NOTIFY` (download `LOG_CHUNK`) | `58f0d856-75f3-4ba8-bd93-080a7a46ccc1` |
| `CTRL` (commandes, write + indicate) | `0bcda5bb-bb42-41de-9ab2-f5bfab65aeac` |

Canaux exposés au pipeline (8 signaux, un par signal — axes IMU séparés au décodage) :

| Canal | Type | Unité | Débit |
|---|---|---|---|
| `ch_01`, `ch_02` | `emg_raw` | µV | 2000 Hz (batch 20 ms → 40 éch./canal) |
| `imu_acc_x/y/z` | `imu_accel` | g | 500 Hz (batch 10 ms → 5 éch. × 3 axes) |
| `imu_gyro_x/y/z` | `imu_gyro` | dps | 500 Hz (batch 10 ms → 5 éch. × 3 axes) |

Codec fil (`src/adapters.rs`) : trame `[A5 5A][type u8][seq u32 LE][ts µs u32 LE][len u16 LE]
[payload][CRC16-CCITT-FALSE u16 LE]`, CRC calculé sur `type` → fin de `payload`. Resynchronisation
après déchet, trous de `seq` détectés → `dropped_samples` comptés et journalisés (aucune perte
silencieuse), doublons ignorés et comptés, types inconnus comptés, rebouclage d'horloge `ts`
(≈ 71,6 min) détecté. Tests unitaires du codec dans `src/adapters.rs` (`#[cfg(test)]`).

**Échelles « à valider » (phase 2 hardware)** — valeurs par défaut = datasheet de la puce choisie
aux plages supposées, pas une mesure :

- EMG `emg_uv_per_lsb = 1.0` — **À VALIDER** (décision ouverte O6 : gain PGA ADS1299 non tranché,
  cible 6–12) ; marqueur honnête « code ADC brut », pas une conversion µV réelle.
- Accéléro `acc_mg_per_lsb = 0.061` — **À VALIDER** (O2 ; plage ±2 g supposée, IMU LSM6DSO D13).
- Gyro `gyro_dps_per_lsb = 0.00875` — **À VALIDER** (O2 ; plage ±250 dps supposée).

**En attente de la phase 2 hardware** (SENSOR-WIRE.md §5–§6, §8) : format des commandes `CTRL`
(`START_ACQ`, `SET_RATES`, `SET_TIME`…) et de leurs accusés — `CTRL` (write + indicate) n'est donc
**pas** souscrit pour l'instant (btleplug 0.13.5 n'expose pas `indicate`) ; format des chunks
`LOG_CHUNK` (download de logs non implémenté) et des payloads `STATUS`/`EVENT` (reçus et comptés,
non décodés) ; recalage d'horloge `SET_TIME` ; branchement de `dropped_samples` dans le bloc
PROTOCOL (`BlockWire.dropped_samples` reste `None` — comptage adaptateur + logs pour l'instant) ;
validation sur vrai capteur de la checklist §8 de SENSOR-WIRE.md. Pas d'adaptateur de *replay*
dans `src/` (seul un `DummyAdapter` de test existe).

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

**Intégration MyoX (2026-12-14)** : le capteur maison MyoX (sEMG 2 canaux + IMU 6 axes, BLE)
est branché via `--adapter myox` (voir « Capteurs »). Le pipeline d'enregistrement groupe
désormais les canaux par `data_type` (blocs et séquences indépendants par flux — PROTOCOL.md
§2/§7), nécessaire pour cohabiter avec les trois flux MyoX (EMG 2000 Hz + accéléro/gyro
500 Hz) ; comportement MyoWare (flux unique) inchangé. Échelles physiques et commandes `CTRL`
en attente de la phase 2 hardware (points listés plus haut).

Le daemon est en **Rust** (`src/*.rs`) ; la coque native est en TypeScript/Tauri
(`desktop/sensor-relay-shell/`). Le backend est Django (hors périmètre).

Compte rendu détaillé par feature : [`../../prompts/desktop/PROGRESSION.md`](../../prompts/desktop/PROGRESSION.md).
