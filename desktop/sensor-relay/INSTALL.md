# Installation de sensor-relay

Guide d'installation du module PC : **macOS** (coque Tauri, `.dmg` glisser-déposer)
et build développeur (Rust). Les versions sont publiées dans les GitHub Releases
(`agent-v<version>`). Le code source est dans `desktop/sensor-relay/` du dépôt.

> **Note** : la branche « Python / `uv` » a été supprimée. Le daemon est un binaire
> Rust (`sensor-relay`, crate `desktop/sensor-relay/`) embarqué comme sidecar de la
> coque Tauri (`desktop/sensor-relay-shell/`). Le backend est Django (hors périmètre).

## Statut par plateforme

| Plateforme | Statut | Chemin principal |
|---|---|---|
| macOS 13+ (Apple Silicon / Intel) | ✅ Supporté | `.dmg` glisser-déposer (coque Tauri, P17) |
| Windows 10/11 x64 | ⏳ Hors périmètre (coque Tauri à démarrer) | — |

## Installation complète (macOS) — du DMG à la capture du capteur

### 1. Prérequis

- Un Mac (macOS 13+ ; Apple Silicon ou Intel). **Le build et le `.dmg` se produisent
  sur le Mac — pas sous Linux** (`make bundle` échoue ailleurs).
- Le backend joignable par le relay (`GET <api_base_url>/protocol/` répond).
- Bluetooth activé et l'app autorisée à utiliser Bluetooth — exigé pour la découverte
  du capteur.

### 2. Construire et installer le `.dmg`

Depuis le dépôt, **dans `desktop/sensor-relay/`** (avec `cargo` et Node.js installés) :

```bash
make bundle          # UI (Vite) → sidecar Rust (cargo) → Tauri (.app + .dmg)
```

Ceci produit `desktop/sensor-relay-shell/src-tauri/target/release/bundle/macos/EMG Agent.app`
et le `.dmg` correspondant (non signé/notarisé — signature/notarisation hors périmètre).

Installation : ouvrir le `.dmg`, **glisser « EMG Agent » dans Applications**.
Si la release est signée + notarisée, l'app s'ouvre telle quelle ; sinon clic droit →
**Ouvrir** une fois (Gatekeeper).

**App lancée par double-clic** : la coque Tauri démarre le sidecar `sensor-relay daemon`
et l'interface (fenêtre native + barre système + wizard de premier lancement). Tout le
flux (connexion, capteurs, séance, statut) passe par l'interface — pas de CLI.

### 3. Configuration — premier lancement

Le relay a besoin d'au moins une URL de backend. Trois sources, dans l'ordre de priorité
(la plus forte d'abord) :

| Source | Exemple |
|---|---|
| Variables `SENSOR_RELAY_*` | `SENSOR_RELAY_API_BASE_URL=https://…` |
| Fichier TOML `[sensor-relay]` | `~/Library/Application Support/emg-agent/config.toml` |
| Valeurs par défaut | `http://localhost:8000` |

(Le préfixe historique `EMGAGENT_*` est accepté.)

**Configuration via l'interface** : l'onglet **Réglages** de la coque permet de poser
l'URL du backend. En glanage via terminal :

```bash
export SENSOR_RELAY_API_BASE_URL=https://backend.example.test
```

Le TOML écrit par `sensor-relay doctor`/`daemon` indique la valeur effective — l'app
lit la même configuration au démarrage.

### 4. Connexion au backend (compte)

La connexion se fait **via l'interface de l'app** (wizard de premier lancement → étape
connexion → flux « device code » : code affiché + navigateur). Les jetons sont stockés
dans le Trousseau macOS (`--insecure-file-store` pour un fichier 0600 en dev).

### 5. Vérifier que tout fonctionne (checklist)

1. L'app s'ouvre sur le wizard de premier lancement (pas d'erreur au démarrage).
2. Le backend est joignable depuis l'interface (sondage `/protocol/` OK).
3. La connexion au backend a réussi (profil visible).
4. Un capteur est découvert (badge/liste) ; une séance démarre et s'arrête proprement.
5. Le statut de synchronisation (outbox) est à zéro à la fin de séance.

### Points de vigilance honnêtes

- **Le `.dmg` n'est pas fabriqué sous Linux** — build sur le Mac (ci-dessus) ou via la CI
  de release (`agent-v*`). L'absence de build local ne doit pas faire conclure que le
  chemin d'installation est vérifié.
- **Le profil MyoWare est une approximation** (cf. `docs/P16-capture-myo-ware.md`) : il
  repose sur le POC d'origine, pas sur une campagne de mesures.

## Version développeur (Rust)

Prérequis : macOS 13+ (Apple Silicon ou Intel) ou Linux pour le daemon lui-même,
Rust ≥ 1.94 (coque), Node.js 20+, et les dépendances système de Tauri si vous build
la coque (`tauri` CLI, Xcode, WebKit).

```bash
cd desktop/sensor-relay
make build        # cargo build --locked (debug)
make run          # daemon (adaptateur myoware BLE, API locale sur 127.0.0.1:8420)
make doctor       # diagnostic de l'installation
make version      # version du module
```

Variables d'environnement : `SENSOR_RELAY_*` (préfixe historique `EMGAGENT_*` accepté) —
`SENSOR_RELAY_API_BASE_URL`, `SENSOR_RELAY_CONTROL_PORT`, `SENSOR_RELAY_LOG_LEVEL`, etc.

Commande de dev de l'UI statique (dev uniquement, voir P12) :

```bash
make build-ui     # copie ../sensor-relay-ui/dist → static/
```

Puis lancer le daemon avec `--dev-mode` pour servir `/ui/*` (404 sinon).

## Désinstallation

- **macOS** : glisser « EMG Agent » à la Corbeille. Données conservées dans
  `~/Library/Application Support/emg-agent` ; les jetons restent au Trousseau.
- Le sidecar n'écrit rien en dehors de `~/Library/Application Support/emg-agent`
  (données, config, logs, jetons).

## Références

- Conventions de développement : [`AGENTS.md`](AGENTS.md)
- Consignes par feature : [`docs/00-index.md`](docs/00-index.md), `docs/P01…P18`
- Procédure de release : [`../../documentation/desktop/release.md`](../../documentation/desktop/release.md) (macOS)
- Coque Tauri : [`../sensor-relay-shell/README.md`](../sensor-relay-shell/README.md)
