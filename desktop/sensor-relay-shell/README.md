# EMG Agent — coque Tauri (P17)

Fenêtre native macOS de l'agent `emg-agent` : fenêtre native + barre système
+ notifications natives + wizard de premier lancement (P18). Le **daemon
Python** (`desktop/sensor-relay/`) tourne comme **sidecar** interne — ce n'est
plus un localhost visible par l'utilisateur.

## Ordre des builds

1. **UI** (Vite) — `npm run build` (dans ce dossier)
2. **Sidecar** (PyInstaller) — `bash ../sensor-relay/packaging/build_sidecar_macos.sh`
   → `src-tauri/binaries/emg-agent-<triple>`
3. **Tauri** — `npx tauri build --bundles app` (le `.app` + le `.dmg` via hdiutil)

C'est l'ordre suivi par `packaging/build_tauri_macos.sh` (appelé par `make bundle`
depuis `desktop/sensor-relay/`).

## Commandes

| Commande | Rôle |
|---|---|
| `make shell-check` (depuis `desktop/sensor-relay/`) | tsc + eslint + vitest + cargo test |
| `make shell-dev` | sidecar PyInstaller + `tauri dev` |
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
- `set_tray_state(state, label, sessionActive)` — draine l'icône du tray

Déjà en place dans la SPA : polling `/v1/status` (~1 s) qui pilote la barre
système ; les notifications natives (capteur perdu, envoi bloqué, séance
terminée…) passent par le même `MenuController`.

## Désinstallation

L'app et le daemon sont dans les mêmes artefacts que P14 : l'installation
(`.dmg` glisser-déposer) et le désinstallation (données conservées, LaunchAgent à
retirer/desactiver, Trousseau à vider) sont documentés dans
[`documentation/desktop/release.md`](../../documentation/desktop/release.md).
Le `.dmg` de P17 utilise les mêmes chemins de données que P14.
