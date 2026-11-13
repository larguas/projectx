# Installation de sensor-relay (`emg-agent`)

Guide d'installation sur PC : **macOS** (supporté) et **Windows** (à venir — feature P15).
Le code source est dans `desktop/sensor-relay/` du dépôt.

## Statut par plateforme

| Plateforme | Statut | Notes |
|---|---|---|
| macOS 13+ (Apple Silicon / Intel) | ✅ Supporté | BLE natif, Keychain, barre de menus (`emg-agent app`) |
| Windows 10/11 | ⏳ À venir (P15) | Ports COM, pilotes série, installateur signé — voir [§ Windows](#windows-à-venir--p15) |

## macOS

### 1. Prérequis

- macOS 13 Ventura ou plus récent (Apple Silicon ou Intel).
- Python 3.12 ou plus récent (`python3 --version`).
- [uv](https://docs.astral.sh/uv/) :

```bash
curl -LsSf https://astral.sh/uv/install.sh | sh
```

### 2. Installation

```bash
cd desktop/sensor-relay
make install            # uv sync → venv local .venv
uv run emg-agent doctor # vérifie l'installation
```

- **Barre de menus** (icône + notifications, macOS uniquement) : installer l'extra
  `macos` (paquet `rumps`) puis lancer `emg-agent app` :

```bash
uv sync --extra macos
uv run emg-agent app
```

Sans l'extra, `emg-agent app` fonctionne quand même avec un repli générique
(sans icône de barre de menus).

### 3. Vérification — `emg-agent doctor`

Affiche : version, OS, plateforme, **chemins exacts** (data / config / logs / cache),
configuration effective et dépendances optionnelles. En cas de problème, c'est le
premier réflexe. Exemple de sortie (Linux ; les chemins macOS diffèrent) :

```text
┃ Dossier ┃ Chemin                                   ┃ OK ┃
│ data    │ ~/.local/share/emg-agent                 │ ✓  │
│ config  │ ~/.config/emg-agent                      │ ✓  │
│ logs    │ ~/.local/state/emg-agent/log             │ ✓  │
│ cache   │ ~/.cache/emg-agent                       │ ✓  │
```

### 4. Configuration

Trois sources, par priorité décroissante : **options CLI > variables `EMGAGENT_*`
> fichier TOML > défauts**.

Fichier TOML (chemin affiché par `doctor`, section `[emgagent]`) :

```toml
[emgagent]
api_base_url = "https://backend.mondomaine.fr"  # défaut : http://localhost:8000
control_port = 8420                              # API locale sur 127.0.0.1
log_level = "INFO"                               # DEBUG / INFO / WARNING / ERROR
```

Équivalent en variable d'environnement : `EMGAGENT_API_BASE_URL=...` (préfixe
`EMGAGENT_` + nom du champ en majuscules).

### 5. Connexion au backend (compte)

```bash
uv run emg-agent login    # flux « device code » : un code est affiché, à saisir dans le navigateur
uv run emg-agent whoami   # profil de l'utilisateur connecté
uv run emg-agent logout   # déconnexion (blacklist serveur + suppression locale)
```

Les jetons sont stockés dans le **trousseau de l'OS** (Keychain sous macOS).
`--insecure-file-store` (disponible sur `daemon`, `app`, `run`) stocke les jetons
en fichier 0600 : **développement uniquement**, à n'utiliser que si le trousseau
est indisponible.

### 6. Capteurs

- **BLE** : natif sous macOS (CoreBluetooth via `bleak`), rien à installer. Au
  premier scan, macOS peut demander l'autorisation d'accès au Bluetooth
  (Réglages → Intimité et sécurité → Bluetooth).
- **Série USB** : dépend de la puce du câble/bridge :

| Puce | Pilote sous macOS | Port créé |
|---|---|---|
| FTDI FT232 / FT2232 / FT4232 | natif (CDNSSerial) | `/dev/cu.usbserial-*` |
| CP210x (Silicon Labs) | natif depuis macOS 12.4+ | `/dev/cu.usbmodem*` |
| CH340 / CH341 | **tiers requis** (ex. Homebrew) | à tester sur ARM64 |

Détection et diagnostic :

```bash
uv run emg-agent sensors scan --adapter ble      # ou --adapter serial
uv run emg-agent sensors info                    # modèle, n° de série, firmware, canaux
uv run emg-agent sensors dump ...                # flux brut local (.npz), sans backend
```

### 7. Lancer une séance

Mode « app » (barre de menus + daemon + UI web locale) :

```bash
uv run emg-agent app
# UI locale : http://127.0.0.1:8420/ui  (port = control_port ; le jeton est lu automatiquement)
```

Mode headless (daemon séparé + CLI) :

```bash
uv run emg-agent daemon                        # API locale sur 127.0.0.1:8420
uv run emg-agent status                        # connexion, capteurs, séance, outbox
uv run emg-agent record start --athlete <id>   # [--setup <id>] [--sensor <id>] [--type calibration]
uv run emg-agent mark ...                      # ajouter un marqueur à la séance en cours
uv run emg-agent record stop                   # arrêt + vidage de l'outbox (barre de progression)
```

Essai sans capteur ni backend réel (capteur simulé + faux backend local) :

```bash
make fake-backend   # terminal 1 : faux backend sur http://localhost:8100
EMGAGENT_API_BASE_URL=http://localhost:8100 make run-fake   # terminal 2
```

### 8. Logs et dépannage

| Besoin | Commande / piste |
|---|---|
| Dernières lignes du journal JSON | `emg-agent logs` |
| État de synchronisation (outbox) | `emg-agent outbox` |
| Journal complet | dossier `logs` affiché par `doctor` |
| Port 8420 occupé | le daemon bascule sur un port libre (affiché au démarrage) ; sinon `EMGAGENT_CONTROL_PORT=…` |
| Capteur BLE introuvable | autorisation Bluetooth macOS, capteur appairé/branché, redémarrer le daemon |
| Disque | le spool local est purgé au-delà de `spool_max_mb` (défaut 2048 Mo) ; garder ≥ 2 Go libres |

### 9. Désinstallation

```bash
rm -rf .venv                          # venv local du projet
# données utilisateur (chemins exacts via emg-agent doctor) :
rm -rf ~/.local/share/emg-agent ~/.config/emg-agent ~/.local/state/emg-agent ~/.cache/emg-agent
```

Sous macOS, les chemins réels sont ceux affichés par `emg-agent doctor`
(Library/Application Support, etc.) ; le trousseau (Keychain) conserve les jetons
jusqu'à `emg-agent logout`.

## Windows (à venir — P15)

**Le port Windows n'est pas encore livré** : l'agent cible aujourd'hui macOS.
Rien à installer pour l'instant ; le suivi est dans [`docs/P15-windows-port.md`](docs/P15-windows-port.md).

Ce qui est prévu, et les préparations possibles dès maintenant :

- **Prérequis** (quand ce sera livré) : Windows 10/11, Python 3.12+, uv —
  même procédure qu'en macOS (§ 1–2).
- **Série USB** : ports `COMx` ; pilotes à installer selon la puce du bridge :
  - FTDI (FT232/FT2232/FT4232) : pilote officiel D2XX ou CDCM — <https://ftdichip.com/drivers/>
  - CP210x (Silicon Labs) : VCP officiel — <https://www.silabs.com/software-tools-certification/vcp-drivers>
  - CH340/CH341 : pilote tiers (ex. lichee.dev) — à valider sur Windows.
- **Packaging** : PyInstaller + installateur (Inno Setup ou MSIX), **signature de
  code** pour éviter SmartScreen ; mises à jour identiques au macOS.
- **BLE** : à qualifier lors du port (WinRT via `bleak`).

## Références

- Conventions de développement : [`AGENTS.md`](AGENTS.md)
- Consignes par feature : [`docs/00-index.md`](docs/00-index.md), `docs/P01…P15`
- Cibles Makefile (`install`, `run`, `run-fake`, `fake-backend`, `check`, …) : voir README.
