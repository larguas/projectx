# P17 — Coque Tauri : fenêtre native, barre système et sidecar inchangé

## Objectif
Remplacer l'« UI locale servie en localhost » de P12 (`emg-agent app` : barre de menus Python + navigateur ouvert sur `http://127.0.0.1:<port>/ui`) par une **coque Tauri native** : fenêtre native (pas de navigateur), barre de menus native, notifications natives, **aucun localhost pour l'utilisateur final**. Le **daemon Python reste inchangé** et tourne comme **sidecar**.

Le point de contrôle reste le même : l'utilisateur ne voit jamais de port, d'URL de loopback ni d'onglet. La fenêtre native est l'application ; le daemon est le moteur.

## Pré-requis
- P16 terminée (daemon, API, UI, capteur, outbox, monitoring tous fonctionnels).
- Compte Apple Developer (99 $/an) pour la signature/notarisation (P14).
- Un Mac de développement (build Tauri et tests de l'artefact). Les tests Python (`make check`) restent possibles sous Linux.

## Décisions d'architecture (rappel — opposables)
1. **Daemon Python inchangé** : même package `emg_agent`, mêmes commandes CLI, mêmes endpoints (`/v1/*`, `/v1/live`, `/v1/events/ws`). Aucune logique métier ajoutée dans la coque.
2. **Tauri = seul chrome** : fenêtre + barre système + notifications + cycle de vie. Pas de navigateur par défaut. `emg-agent app` devient dev-only, pas le mode produit.
3. **localhost = IPC interne, jamais un écran** : le sidecar écoute sur `127.0.0.1:<port>` et le frontend de la fenêtre parle à cette API via HTTP/WebSocket. L'utilisateur n'ouvre jamais cette URL ; la barrière Host/Origin/jeton (P09) n'évolue pas.
4. **SPA embarquée en ressources Tauri, pas servie** : le React SPA (`desktop/sensor-relay-ui/`) est construit par Vite et **embarqué dans la coque** comme assets statiques. Le daemon ne sert plus son UI en production ; `/ui/` reste servi en dev uniquement.
5. **Sidecar = binaire PyInstaller embarqué** : le daemon est construit en un binaire (macOS arm64/x86_64, Windows x64) et embarqué comme *sidecar* Tauri (`externalBin`). Le shell le spawn (et le tue à la sortie). Discovery inchangé : le sidecar écrit `daemon.json` (port/pid) ; le shell le lit via IPC.
6. **Logique de statut/tray portée en TS** (pas de duplication Rust) — `tray_state_for`, `label_for`, `session_active`, `ACTIVE_SESSION_STATES`. Le daemon répond `/v1/status` ; le shell poll ~1 s (le contrat du tray P12, conservé).
7. **Premier lancement : écran de wizard natif** (voir P18) — jamais de terminal, jamais de navigateur (le flux device code ouvre le navigateur sur l'**app web**, jamais sur localhost).
8. **CLI reste** : `emg-agent daemon|login|setup|status|sensors|record` inchangée pour le dev et le headless. L'app finale n'y touche jamais.

## Périmètre
### Coque Tauri (`desktop/sensor-relay-shell/` — frontend React + Rust)
- [ ] Échafaudage Tauri (Rust + frontend React), `tauri.conf.json`, capabilities (CSP, requêtes loopback, notifications).
- [ ] Frontend = SPA portée depuis `desktop/sensor-relay-ui/` (mêmes écrans, mêmes tests) : bootstrap du jeton via commande IPC `get_sidecar_config()` (retournant `{ base_url, token }` lus depuis le sidecar) au lieu de `/ui/config` (fetch) ; aucune URL localhost révélée à la page.
- [ ] Fenêtre native : décorations système (macOS/Windows/Linux), thème clair/sombre hérité des thèmes existants, hide-to-tray au close (comportement barre de menus macOS), `LSUIElement` (pas d'icône Dock sous macOS).
- [ ] Barre système native (Tauri tray) : icône à états (gris/vert/orange/rouge), menu (étiquette d'état, « Ouvrir l'interface », « Démarrer/Arrêter la séance », « Quitter »), notifications natives (capteur perdu, envoi bloqué, séance terminée/annulée/échec, réauthentification requise, mise à jour requise).
- [ ] Sidecar : spawné au lancement de la fenêtre (stderr/stdout redirigés vers les logs du sidecar), tué proprement à la sortie ; Discovery du port via `daemon.json` (même fichier, même schéma `{port,pid,started_at}`) ; repli si le sidecar meurt (bannière « démarrage… », redémarrage avec backoff, état d'erreur exploitable).
- [ ] IPC (nouveaux — shell ↔ frontend) :
  - `get_sidecar_config() → { base_url, token }` — lu du fichier `daemon.json` + `control-token` ; bloqué tant que le sidecar est absent (réponse d'erreur exploitable).
  - `show_window()` — focus/affiche la fenêtre (raccourci barre système).
  - `quit_app()` — arrête le sidecar proprement, sort.
- [ ] Packaging : `.app` + `.dmg` (macOS, signé + notarisé) et installateur Windows (NSIS/MSI) via `tauri build` ; scripts `packaging/` adaptés (signature et notarisation — existants) ; CI adaptée (release sur étiquette `agent-v*`).
- [ ] Codesign/notarisation : identiques aux P14/P15 (Developer ID, hardened runtime, `xcrun notarytool submit --wait`, `stapler`) ; certificats par variable d'environnement.
- [ ] Icône de bundle persistante (`com.emgagent.desktop`), nom de produit variable (`EMG_PRODUCT_NAME`), version issue de `pyproject.toml` (`CLIENT_VERSION`) — identique à P14/P15.
- [ ] Documenter l'ordre des builds : UI (Vite) → sidecar (PyInstaller) → Tauri (`tauri build`).

## Hors périmètre
- **Daemon Python inchangé** : aucune modification du package `emg_agent` (hormis le retrait optionnel de `/ui/` en production, voir « Découplage P12 »).
- Réécriture de l'UI en natif pur (Qt, SwiftUI…) : non. La SPA web reste la UI.
- Changement du protocole (blocs, encodage, séquence) : non.
- Backend/frontend principal : non touchés.
- Mise à jour automatique installée (updater Tauri) : **hors périmètre** — la mise à jour reste « notification + lien » (P14) ; l'updater Tauri est une suite future.

## Interfaces / modules
### Nouveaux / modifiés
```text
desktop/sensor-relay-shell/           # NOUVEAU — coque Tauri
├── package.json  tsconfig.json  vite.config.ts  index.html
├── src/                              # SPA portée depuis sensor-relay-ui/
│   ├── App.tsx  main.tsx
│   ├── lib/api.ts                    # client de l'API locale (même contrat)
│   ├── lib/ipc.ts                    # commandes Tauri (get_sidecar_config…)
│   ├── lib/tray-logic.ts             # fonctions pures portées depuis ui/app.py
│   └── screens/…                     # écrans (Home, Sensors, Settings, Setup, …)
├── src-tauri/
│   ├── src/main.rs                   # Tauri : fenêtre, tray, notifications, IPC
│   ├── src/sidecar.rs                # spawn/kill du sidecar, lecture daemon.json
│   ├── capabilities/default.json      # CSP + fenêtre + notifications + requêtes loopback
│   ├── tauri.conf.json                # bundle, LSUIElement, ressources, icônes
│   └── binaries/                     # sidecar embarqué (build)
└── dist/                             # build Vite → assets embarqués dans la coque

desktop/sensor-relay/                 # DAEMON — INCHANGÉ (P17)
├── src/emg_agent/                    # (cli, config, platform, adapters, devices,
│   │                                 #  collector, buffer, storage, auth, transport,
│   │                                 #  sessions, control, monitoring — inchangés)
│   └── ui/                           # (P12) static.py conservé pour la DEV navigateur ;
│                                     #  non servi en production (découplage P12)
└── packaging/
    ├── build_sidecar_macos.sh        # NOUVEAU — PyInstaller → binaire sidecar (remplace build_macos.sh)
    ├── build_sidecar_windows.ps1     # NOUVEAU — idem (remplace emg-agent-win.spec)
    ├── info.plist.in                 # conservé (identifiant, version, LSUIElement, Bluetooth)
    └── (signature/notarisation/DMG scripts — adaptés)
```

### Contrat IPC (nouveaux — shell ↔ frontend)
- `get_sidecar_config() → { base_url, token }` : lu du fichier `daemon.json` + `control-token` ; bloqué tant que le sidecar est absent (réponse d'erreur exploitable).
- `show_window()` : focus/affiche la fenêtre (raccourci barre système).
- `quit_app()` : arrête le sidecar proprement, sort.

### Contrats inchangés (non négociables)
- `daemon.json` : `{ port, pid, started_at }` — 0600, écrit par le sidecar, lu par CLI et coque.
- Token `control-token` (0600, `load_or_create_token`) — même fichier, même valeur.
- `/v1/status` (état agrégé), `/v1/session/*`, `/v1/sensors/*`, `/v1/settings`, `/v1/markers/*`, `/v1/auth/*`, `/v1/outbox`, `/v1/live` (WS), `/v1/events/ws` (WS).
- Barrières : Host loopback, Origin absent (non navigateur) ou loopback, jeton Bearer temps constant, pas de CORS.

## Décisions à figer au démarrage de la feature
- **Tauri v2** (pas v1) : plugin ecosystem (tray, notification, shell, window-state), `capabilities/`, `beforeDevCommand`. macOS d'abord (macOS 13+), Windows x64 ensuite.
- **Frontend identique à P12** (React 18 + Vite + Tailwind + TypeScript + i18n FR/EN) : aucune réécriture fonctionnelle de l'UI ; bootstrap et configuration de l'API adaptés.
- **Python reste l'unique interprète d'état** : la coque ne maintient pas de copie d'état du sidecar (status/session/outbox) — elle poll via `/v1/status` et affiche.
- **Notifications** : plugin `notification` de Tauri (notifications natives). Triggers : mêmes transitions que P12 (capteur perdu, envoi bloqué, séance terminée/annulée/échec, reauth, mise à jour). Pas de pilotage dans la coque.
- **Sidecar = PyInstaller embarqué** (`externalBin`) : binaire unique par plateforme (arm64/x86_64 macOS, x64 Windows) ; mêmes dépendances natives (bleak/pyobjc/pyserial) ; signature identique. Aucune réévaluation du `.spec` Python.
- **Dev** : `make dev` = `tauri dev` (hot reload) + sidecar lancé par le shell (mode dev : le sidecar vient du venv local, pas du binaire) ; le chemin navigateur (`emg-agent daemon` + page web) reste disponible en dev uniquement.
- **Fenêtre au démarrage** : ouverte (jamais cachée) — wizard P18 au premier lancement, sinon écran principal.

## Tâches
### Échafaudage (P17)
- [ ] Créer `desktop/sensor-relay-shell/` (Tauri v2, frontend React, TypeScript strict).
- [ ] Porter la SPA de `desktop/sensor-relay-ui/` (écrans, tests, i18n, thème) avec : fetch de l'API à partir de `lib/api.ts` (base_url + token injectés par IPC) — réécrire seulement `bootstrap()`, pas la logique métier.
- [ ] `lib/ipc.ts` : commandes `get_sidecar_config`, `show_window`, `quit_app`.
- [ ] `lib/tray-logic.ts` : port des fonctions pures `tray_state_for`, `label_for`, `session_active`, `ACTIVE_SESSION_STATES` + `MenuController` (notifications) — tests portés et alignés (mêmes cas que `ui/app.py`).

### Coque Rust (`src-tauri/`)
- [ ] `main.rs` : fenêtre, tray, notifications, spawn sidecar, IPC commands.
- [ ] `sidecar.rs` : spawn/kill du sidecar (`emg-agent daemon`, stderr/stdout redirigés), lecture `daemon.json`, backoff/repli si pas de sidecar, tuer au quit.
- [ ] `capabilities/` : CSP strict (requêtes loopback `127.0.0.1` + WebSockets `ws://127.0.0.1`), fenêtre, notifications, IPC ; pas de droits excessifs.
- [ ] `tauri.conf.json` : bundle (`.app` macOS, `.msi`/`.exe` Windows), `LSUIElement` (pas de Dock), icônes, thème, `beforeDevCommand` (Vite).

### Packaging & release (P17 — remplace P14/P15 packagings)
- [ ] `packaging/build_sidecar_macos.sh` : PyInstaller → binaire sidecar (arm64/x86_64) ; test de l'artefact (démarrage + `/v1/status`).
- [ ] `packaging/build_sidecar_windows.ps1` : idem (x64, NSIS/MSI).
- [ ] `packaging/build_tauri_macos.sh` / `build_tauri_windows.ps1` : `tauri build` → `.app`/`.dmg` / `.msi`/`.exe`.
- [ ] Signature/notarisation : mêmes outils que P14 (Developer ID, hardened runtime, `notarytool`, `stapler`) ; CI (release sur `agent-v*`) adaptée.
- [ ] `make dev` (Tauri + sidecar dev), `make bundle` (binaire + Tauri), `make check` (Python + Tauri + SPA tests).
- [ ] Documenter : ordre des builds, commandes make, désinstallation (données conservées, LaunchAgent, Trousseau).

### Découplage P12 (l'ancien chemin devient dev-only)
- [ ] Le daemon conserve `/ui/` + `ui/static.py` pour la dev navigateur ; **non servi en production** (optionnel : gardé derrière `EMGAGENT_DEV_MODE`).
- [ ] `emg-agent app` : conservé en dev — explicitement **non documenté comme mode produit** ; remplacé par la coque Tauri.

## Tests
- **Python** : suite existante inchangée (aucun touch de `src/emg_agent/` sauf retrait optionnel `/ui/`).
- **Frontend SPA** : tests Vitest existants portés (même couverture) + nouveau test du bootstrap IPC (`get_sidecar_config` injecté).
- **Rust/Tauri** :
  - tests unitaires de la coque (`main.rs`, `sidecar.rs` — génération de la commande, backoff, tuer au quit, refus si sidecar absent) ;
  - test du mirror de l'état du tray (`tray-logic.ts`) aligné sur les tests de `ui/app.py`.
- **E2E** : Playwright SPA (connexion → séance → arrêt → fin) toujours possible en dev navigateur ; E2E de la fenêtre Tauri (tauri-driver, exige macOS) pour le parcours complet (démarrage → wizard P18 → séance → arrêt).
- **Packaging** : test de l'artefact buildé (`make bundle`) — l'app s'ouvre, `status` répond, fenêtre visible, sidecar tué à la sortie.
- **Checklist manuelle macOS** (Mac neuf) : installation, premier lancement (P18), séance simulée puis réelle, notifications, démarrage automatique, désinstallation (données conservées).

## Critères d'acceptation
- [ ] Un coach installe le `.dmg` signé/notarisé et ouvre **la fenêtre native** (pas de navigateur, pas de localhost, pas de terminal).
- [ ] Au premier lancement : wizard P18 complet dans la fenêtre native ; pas de terminal ni de navigateur.
- [ ] Daemon inchangé : endpoints/contrats/authentification/états identiques (tests de contrat ouverts).
- [ ] Barre système native : icône à états, menu (« Ouvrir l'interface », « Démarrer/Arrêter », « Quitter »), notifications natives (capteur perdu, envoi bloqué, séance terminée).
- [ ] Sidecar tué proprement au quit ; `daemon.json` lu sans échec ; les logs restent dans le dossier utilisateur (inchangés).
- [ ] `make check` passe (Python + Tauri + SPA) ; `make bundle` produit un artefact signé notarisé.
- [ ] `emg-agent app` n'apparaît plus dans la documentation produit (dev-only).

## Points ouverts (à trancher au démarrage de P17)
- Tauri v1 vs v2 (recommandé v2).
- Empaqueter la SPA comme ressources Tauri vs servir par le sidecar (recommandé ressources — localhost jamais accessible à l'utilisateur final).
- Notifications en macOS : `notification` plugin (testé en réel — pas de faux vert).
- LaunchAgent (démarrage automatique) : reste dans le daemon Python (`platform/macos.py`) — inchangé.
