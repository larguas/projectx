# EMG Agent — coque Tauri (P17)

Fenêtre native macOS de l'agent : fenêtre native + barre système
+ notifications natives + wizard de premier lancement (P18). Le **daemon Rust**
(`desktop/sensor-relay/`, binaire `sensor-relay`) tourne comme **sidecar**
interne — ce n'est plus un localhost visible par l'utilisateur.

## Ordre des builds

1. **UI** (Vite) — `npm run build` (dans ce dossier)
2. **Sidecar** (Rust, cargo release) — `bash ../sensor-relay/packaging/build_sidecar_macos.sh`
   → `src-tauri/binaries/sensor-relay-<triple>`
3. **Tauri** — `npx tauri build --bundles app` (le `.app` + le `.dmg` via hdiutil)

C'est l'ordre suivi par `packaging/build_tauri_macos.sh` (appelé par `make bundle`
depuis `desktop/sensor-relay/`). Le sidecar est le binaire Rust `sensor-relay`
(crate `desktop/sensor-relay/`) : plus de PyInstaller ni de daemon Python.

## Auto-mise à jour (Tauri updater)

La coque vérifie au démarrage la manifeste de mise à jour (endpoint + pubkey
configurés dans `src-tauri/tauri.conf.json`, section `plugins.updater`). Si une
mise à jour est disponible, une bannière apparaît (`UpdateBanner`) : le bouton
« Installer et redémarrer » télécharge le bundle, l'installe et relance la fenêtre.

Prérequis de release (à la CI de release) :

- clé de signature `tauri signer` — la **clé publique** est écrite dans
  `plugins.updater.pubkey` (remplacer la valeur `REPLACE_WITH_RELEASE_PUBKEY`) ;
- la CI doit publier `latest.json` + les artefacts dans la même release
  (`createUpdaterArtifacts: true` dans `bundle`, inclus par défaut) ;
- endpoint actuel (défaut) : `https://github.com/larguas/projectx/releases/latest/download/latest.json`.

Si l'endpoint est injoignable ou la clé publique absente, la vérification échoue
silencieusement et aucune bannière ne s'affiche — l'application fonctionne normalement.

## Commandes

| Commande | Rôle |
|---|---|
| `make shell-check` (depuis `desktop/sensor-relay/`) | tsc + eslint + vitest + cargo test |
| `make shell-dev` | sidecar Rust + `tauri dev` |
| `make bundle` | artefact macOS complet (`.app` + `.dmg`) |
| `npx tauri dev` (ici) | coque en dev (requiert le sidecar + npm + Rust) |

## Dépôts

- `src/` — SPA React (portée depuis `desktop/sensor-relay-ui/`)
- `src-tauri/` — Rust : fenêtre, tray, IPC, sidecar (`main.rs`, `sidecar.rs`)
- `dist/` — build Vite, embarqué dans la coque (pas servi)

## IPC (shell ↔ SPA)

- `get_sidecar_config() → { base_url, token }` — lu par IPC depuis `daemon.json` + `control-token`
- `show_window()` — focus/affiche la fenêtre
- `quit_app()` — arrête le sidecar proprement, sort
- `set_tray_state(state, label)` — draine l'icône du tray

Déjà en place dans la SPA : polling `/v1/status` (~1 s) qui pilote la barre
système ; les notifications natives (capteur perdu, envoi bloqué, acquisition
terminée…) passent par le même `MenuController`. Les séances sont pilotées
depuis l'application web du backend (P19) — la barre n'a pas de bascule de
séance.

## Désinstallation

L'app et le daemon sont dans les mêmes artefacts que P14 : l'installation
(`.dmg` glisser-déposer) et le désinstallation (données conservées, LaunchAgent à
retirer/desactiver, Trousseau à vider) sont documentés dans
[`documentation/desktop/release.md`](../../documentation/desktop/release.md).
Le `.dmg` de P17 utilise les mêmes chemins de données que P14.
