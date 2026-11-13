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
  priorité. Chemins exacts des dossiers (data / config / logs / cache) :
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
uv run emg-agent sensors scan --adapter ble   # ou --adapter serial (COMx sous Windows)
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
