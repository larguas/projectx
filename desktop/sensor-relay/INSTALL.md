# Installation de sensor-relay (`emg-agent`)

Guide d'installation sur PC : **macOS** (`.dmg` glisser-déposer) et **Windows**
(installateur signé). Le code source est dans `desktop/sensor-relay/` du dépôt ;
la version développeur (`uv`) est en [§ Version développeur](#version-développeur-uv).

## Statut par plateforme

| Plateforme | Statut | Chemin principal |
|---|---|---|
| macOS 13+ (Apple Silicon / Intel) | ✅ Supporté | `.dmg` glisser-déposer (P14) |
| Windows 10/11 x64 | ✅ Supporté (P15) | installateur Inno Setup signé |

Les versions sont publiées dans les **GitHub Releases** sous l'étiquette
`agent-v<version>` : `EMG-Agent-<version>-<arch>.dmg` (macOS, arm64 et x86_64)
et `emg-agent-setup-<version>.exe` (Windows).

## Installation complète (macOS) — du DMG à la capture du capteur

Ce guide couvre l'**installation du relay sur un Mac**, la **configuration de la
connexion au backend à l'installation** (premier lancement) et la **capture du
capteur MyoWare 2.0 Wireless Shield** (DEV-23387, capteur de test **TEMPORAIRE** —
voir `docs/P16-capture-myo-ware.md`).

### 1. Prérequis

- Un Mac (macOS 13+ ; Apple Silicon ou Intel). **Le build et le DMG se produisent
  sur le Mac — pas sous Linux** (`make build-macos` / `make dmg` échouent ailleurs).
- Le backend joignable par le relay (`GET <api_base_url>/protocol/` répond).
- Bluetooth activé et l'app autorisée à utiliser Bluetooth
  (Réglages Système → Confidentialité et sécurité → Bluetooth) — exigé pour la
  découverte du capteur.

### 2. Construire et installer le `.dmg`

Depuis le dépôt, **dans `desktop/sensor-relay/`** (avec `uv` installé) :

```bash
make build-macos      # emg-agent.app via PyInstaller (EMG_ARCH=arm64|x86_64)
make dmg              # dist/EMG-Agent-<version>-<arch>.dmg (recommandé : create-dmg,
                      # sinon hdiutil) — nécessite macOS
```

Pour un build guidé (avec l'agent opencode sur le Mac, sans toucher au backend/frontend) :
`docs/BUILD-DMG.md` (prompt + interdits).

Alternative CI : pousser un tag `agent-v<version>` (voir
[`documentation/desktop/release.md`](../../documentation/desktop/release.md)) — la release publie `EMG-Agent-<version>-arm64.dmg` et
`-x86_64.dmg` automatiquement.

Installation : ouvrir le `.dmg`, **glisser « EMG Agent » dans Applications**.
Au premier lancement : si la release est signée + notarisée, l'app s'ouvre telle
quelle ; sinon clic droit → **Ouvrir** une fois (Gatekeeper).

**App lancée par double-clic** : le `.app` lancé sans argument démarre la barre
de menus + le daemon + la UI locale (<http://127.0.0.1:8420/ui>) — c'est le mode
`emg-agent app` implicite (P14). L'UI permet aussi de configurer le backend
(onglet **Settings**) — voir §3.

### 3. Configuration à l'installation (premier lancement)

Le relay a besoin d'au moins une URL de backend. Trois sources de configuration,
dans l'ordre de priorité (la plus forte d'abord) :

| Source | Exemple |
|---|---|
| Options CLI (`--api-base-url`) | `emg-agent setup --api-base-url …` |
| Variables `EMGAGENT_*` | `EMGAGENT_API_BASE_URL=http://… ` |
| Fichier TOML `[emgagent]` | `~/Library/Application Support/emg-agent/config.toml` |
| Valeurs par défaut | `http://localhost:8000` |

**A. Assistant interactif `emg-agent setup` (recommandé à l'installation) :**

```bash
# dans l'app : ouvrir le menu → ou bien via terminal (PATH configuré)
# installation : ~/Applications/EMG Agent.app — cliquer droit → “Ouvrir le terminal”
emg-agent setup
```

Sans option, l'assistant pose les questions (URL backend, URL frontend, taille
du bloc, etc.), **sonde `GET /<backend>/protocol/`** (avec `--no-check` pour
ignorer la sonde), puis écrit le TOML de configuration. En CI/scripts :

```bash
emg-agent setup --api-base-url https://backend.example.test \
               --web-base-url https://web.example.test \
               --block-duration-ms 200 --spool-max-mb 2048 --yes
```

**B. Fichier TOML manuel** (`~/Library/Application Support/emg-agent/config.toml`) :

```toml
[emgagent]
api_base_url = "https://backend.example.test"
web_base_url = "https://web.example.test"   # optionnel
control_port = 8420
log_level = "INFO"
```

**C. UI locale** : onglet **Settings** de la UI (<http://127.0.0.1:8420/ui>) —
`api_base_url` y est éditable et persisté (prend effet au prochain démarrage).

Aucune valeur ne fixe de secret : les jetons de connexion restent dans le
trousseau macOS (voir §4).

### 4. Connexion au backend (compte)

```bash
emg-agent login    # flux « device code » : code affiché + navigateur
```

Jetons stockés dans le Trousseau macOS (`--insecure-file-store` pour le
fichier 0600 en dev). `emg-agent logout` pour déconnecter.

### 5. Capture du capteur MyoWare 2.0 Wireless Shield ⚠️ (TEMPORAIRE)

Le profil `myoware_2_0` capture le shield DEV-23387 via BLE. La valeur
`--adapter` est **`myoware` par défaut** (daemon, app, run, `sensors scan/info/dump`).

```bash
emg-agent sensors scan            # découvre le shield (annonce "MyoWare*")
emg-agent sensors info            # informations du capteur (modèle, canaux)
emg-agent sensors dump --seconds 30 --out myo-dump.npz   # enregistrement local .npz
```

- Découplé du backend : `--out <fichier>.npz` écrit la capture localement sans
  connexion.
- Le daemon expose la capture via l'app (barre de menus) : `emg-agent app` —
  détection/séance via l'UI.
- **⚠️ À vérifier sur le shield réel** (premier branchement) :
  débit réel, nature du signal (ENV/RAW), amplitude de repos — corriger
  `sample_rate` dans `adapters/profiles/myoware_2_0.toml` (hypothèse 50 Hz).
  Les UUIDs officiels peuvent ne pas correspondre au firmware — le relay
  retombe automatiquement sur la première caractéristique non standard « notify »
  (repli POC), et logge l'UUID utilisé.
  Détails : `docs/P16-capture-myo-ware.md`.

### 6. Vérifier que tout fonctionne (checklist)

1. App ouvre sur le passage de lancement (pas d'aide/erreur au démarrage).
2. `sensors scan` voit le shield (nom `MyoWare…`).
3. `sensors dump` produit un `.npz` non vide (ou la séance affiche des frames).
4. UI locale <http://127.0.0.1:8420/ui> : backend joignable, capteur listé.
5. `emg-agent setup` (ou Settings UI) a écrit le backend et `/protocol/` répond.
6. `emg-agent login` a stocké le jeton (Trousseau) — le sync/outbox démarre.

### Points de vigilance honnêtes

- **Le `.dmg` n'est pas fabriqué ici** (environnement Linux) — build à effectuer
  sur le Mac (ci-dessus) ou via la release CI `agent-v*`. L'absence de build
  local ne doit pas faire conclure que le chemin d'installation est vérifié.
- **Le profil MyoWare est une approximation** (cf. `docs/P16-capture-myo-ware.md`) :
  il repose sur le POC du 2026-11-29, pas sur une campagne de mesures. La
  valeur `sample_rate` (50 Hz) est une hypothèse ; les UUID documentés sont
  à confirmer. C'est un capteur de test TEMPORAIRE pour valider le chemin de
  capture, **pas** une configuration de référence du capteur maison.


## macOS — installateur `.dmg`

1. Télécharger `EMG-Agent-<version>-arm64.dmg` (Apple Silicon) ou
   `-x86_64.dmg` (Intel) depuis la release.
2. Ouvrir le `.dmg` et **glisser « EMG Agent » dans Applications**.
3. Lancer l'app : icône de barre de menus + UI locale sur
   <http://127.0.0.1:8420/ui>.

Premier lancement : si la release est signée et notarisée, macOS ouvre
directement ; sinon (builds internes) clic droit → **Ouvrir** une fois pour
passer Gatekeeper. Autorisations demandées au besoin : Bluetooth (scan du
capteur), notifications, Trousseau (jetons de connexion).

## Windows — installateur signé

1. Télécharger `emg-agent-setup-<version>.exe` depuis la release.
2. Lancer l'installateur : **pas d'UAC** (installation par utilisateur,
   `PrivilegesRequired=lowest`). Raccourci menu Démarrer (+ Bureau optionnel).
3. Lancer « EMG Agent » : icône de barre système + UI locale sur
   <http://127.0.0.1:8420/ui>.

**SmartScreen** : l'installateur est signé (certificat OV/EV) ; avec un
certificat OV, Windows peut afficher « Plus d'informations → Exécuter quand
même » tant que la réputation n'est pas acquise. Un certificat EV supprime
l'avertissement. Pilotes série USB selon la puce du bridge : FTDI
(<https://ftdichip.com/drivers/>), CP210x (Silicon Labs VCP), CH340/CH341
(tiers) — ports `COMx`.

## Utiliser l'app (les deux plateformes)

- **UI locale** : <http://127.0.0.1:8420/ui> (port = `control_port`, jeton lu
  automatiquement). Connexion au backend, capteurs, séance et marqueurs s'y
  pilotent ; le statut de synchronisation (outbox) y est visible.
- **Démarrage automatique** : réglage dans l'app — écrit une entrée utilisateur
  (LaunchAgent sous macOS, clé `HKCU\…\Run` sous Windows), sans élévation.
- **Configuration** : fichier TOML `[emgagent]` (`api_base_url`, `control_port`,
  `log_level`) ; variables d'environnement `EMGAGENT_*` et options CLI ont la
  priorité. Configuration complète (installation, premier lancement, MyoWare) :
  voir la section « Installation complète » plus haut dans ce fichier. Chemins exacts des dossiers (data / config / logs / cache) :
  `emg-agent doctor` en version développeur, ou :
  - macOS : `~/Library/Application Support/emg-agent`, logs dans `~/Library/Logs/emg-agent` ;
  - Windows : `%APPDATA%\emg-agent`, logs et cache sous `%LOCALAPPDATA%\emg-agent`.
- **Mises à jour** : l'app sonde le backend au démarrage (sonde `/protocol/`)
  et affiche une bannière « mise à jour disponible / requise » avec lien —
  pas d'installation automatique ; télécharger la nouvelle release.

## Désinstallation

- **macOS** : glisser « EMG Agent » à la Corbeille. Données conservées dans
  `~/Library` (voir ci-dessus) ; les jetons restent au Trousseau jusqu'à
  `emg-agent logout`.
- **Windows** : Paramètres → Applications → désinstaller « EMG Agent »
  (entrée créée par l'installateur). Données conservées dans `%APPDATA%` /
  `%LOCALAPPDATA%` ; suppression manuelle si souhaité.

## Version développeur (`uv`)

Pour contribuer ou tester une version non publiée : macOS 13+ ou Windows
10/11 x64, Python 3.12+, [uv](https://docs.astral.sh/uv/)
(`curl -LsSf https://astral.sh/uv/install.sh | sh` sur macOS).

```bash
cd desktop/sensor-relay
make install            # uv sync → venv local .venv
uv run emg-agent doctor # vérifie l'installation (chemins exacts, dépendances)
```

Extras plateforme : `uv sync --extra macos` (barre de menus `rumps`) ou
`uv sync --extra windows` (tray `pystray`, notifications `winotify`).

Commandes principales :

```bash
uv run emg-agent login    # flux « device code » (jeton dans le trousseau OS)
uv run emg-agent app      # barre système + daemon + UI locale
uv run emg-agent daemon   # headless : API locale sur 127.0.0.1:8420
uv run emg-agent status   # connexion, capteurs, séance, outbox
uv run emg-agent sensors scan                 # capteur par défaut : myoware (TEMPORAIRE)
uv run emg-agent sensors scan --adapter ble       # profil prototype_v1 (hypothèse) ; --adapter serial (COMx sous Windows)
uv run emg-agent record start --athlete <id>  # puis : mark / stop
```

Essai sans capteur ni backend réel : `make fake-backend` (terminal 1) puis
`EMGAGENT_API_BASE_URL=http://localhost:8100 make run-fake` (terminal 2).

## Références

- Conventions de développement : [`AGENTS.md`](AGENTS.md)
- Consignes par feature : [`docs/00-index.md`](docs/00-index.md), `docs/P01…P15`
- Procédures de release : [`../documentation/desktop/release.md`](../../documentation/desktop/release.md) (macOS),
  [`release-windows.md`](../../documentation/desktop/release-windows.md) (Windows)
- Cibles Makefile (`install`, `run`, `run-fake`, `check`, `build-macos`,
  `build-windows`, …) : voir README.
