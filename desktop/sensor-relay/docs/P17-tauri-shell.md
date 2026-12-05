# P17 — Coque Tauri : fenêtre native, barre système et sidecar inchangé

> ⚠️ **PARTIELLEMENT SUPERSEDED PAR P19** (livrée le 2026-12-05). Le relay
> n'orchestre plus de séance (le frontend web pilote tout le cycle de vie) ;
> le shell n'a plus d'écrans de séance, la tray n'a plus de bascule de séance,
> et le journal est un écran de debug. Voir
> `P19-material-only-relay.md`. Le reste du document (coque Tauri, fenêtre,
> wizard, sidecar) reste valide.
>
> ⚠️ **Aligné sur le remplacement du sidecar Python par le sidecar Rust** : le
> daemon est maintenant un binaire `sensor-relay` compilé avec Cargo (pas un
> daemon Python embarqué via PyInstaller). Les mentions historiques de
> PyInstaller / `emg_agent` renvoient aux P14–P15 (chemin Python conservé en
> parallèle), pas au périmètre P17.


## Objectif
Remplacer l'« UI locale servie en localhost » de P12 (`emg-agent app` : barre de menus Python + navigateur ouvert sur `http://127.0.0.1:<port>/ui`) par une **coque Tauri native** : fenêtre native (pas de navigateur), barre de menus native, notifications natives, **aucun localhost pour l'utilisateur final**. Le **daemon Rust (`sensor-relay`) tourne comme sidecar** embarqué.

Le point de contrôle reste le même : l'utilisateur ne voit jamais de port, d'URL de loopback ni d'onglet. La fenêtre native est l'application ; le daemon est le moteur.

## Pré-requis
- P16 terminée (daemon, API, UI, capteur, outbox, monitoring tous fonctionnels).
- Compte Apple Developer (99 $/an) pour la signature/notarisation (P14).
- Un Mac de développement (build Tauri et tests de l'artefact). Les tests Rust (`make check`) restent possibles sous Linux.

## Décisions d'architecture (rappel — opposables)
1. **Sidecar Rust `sensor-relay` inchangé** : même protocole (`/v1/*`, `/v1/live`, WS agent `/ws/agent/` — P19), mêmes barrières (Host loopback, jeton Bearer). Aucune logique métier ajoutée dans la coque.
2. **Tauri = seul chrome** : fenêtre + barre système + notifications + cycle de vie. Pas de navigateur par défaut. `emg-agent app` devient dev-only, pas le mode produit.
3. **localhost = IPC interne, jamais un écran** : le sidecar écoute sur `127.0.0.1:<port>` et le frontend de la fenêtre parle à cette API via HTTP/WebSocket. L'utilisateur n'ouvre jamais cette URL ; la barrière Host/Origin/jeton (P09) n'évolue pas.
4. **SPA embarquée en ressources Tauri, pas servie** : le React SPA (`desktop/sensor-relay-ui/`) est construit par Vite et **embarqué dans la coque** comme assets statiques. Le daemon ne sert plus son UI en production ; `/ui/` reste servi en dev uniquement.
5. **Sidecar = binaire Cargo embarqué** : le daemon (`sensor-relay`) est compilé en un binaire unique (macOS arm64/x86_64, Windows x64) et embarqué comme *sidecar* Tauri (`externalBin`, `binaries/sensor-relay-<triple>`). Le shell le spawn (et le tue à la sortie). Discovery inchangé : le sidecar écrit `daemon.json` (port/pid) ; le shell le lit via IPC.
6. **Logique de statut/tray portée en TS** (pas de duplication Rust) — `trayStateFor`, `labelFor`, `acquisitionActive`, `ACTIVE_ACQUISITION_STATES`. Le daemon répond `/v1/status` ; le shell poll ~1 s. P19 : le tray suit l'**acquisition** (`recording`/`paused`/`stopping`), jamais la séance — la coque n'a plus de « Démarrer/Arrêter la séance », la séance est pilotée par le frontend web.
7. **Premier lancement : écran de wizard natif** (voir P18) — jamais de terminal, jamais de navigateur (le flux device code ouvre le navigateur sur l'**app web**, jamais sur localhost).
8. **CLI reste** : `emg-agent daemon|login|setup|status|sensors|record` inchangée pour le dev et le headless. L'app finale n'y touche jamais.

## Périmètre
### Coque Tauri (`desktop/sensor-relay-shell/` — frontend React + Rust)
- [x] Échafaudage Tauri (Rust + frontend React), `tauri.conf.json`, capabilities (CSP, requêtes loopback, notifications).
- [x] Frontend = SPA portée depuis `desktop/sensor-relay-ui/` (mêmes écrans, mêmes tests) : bootstrap du jeton via commande IPC `get_sidecar_config()` (retournant `{ base_url, token }` lus depuis le sidecar) au lieu de `/ui/config` (fetch) ; aucune URL localhost révélée à la page.
- [x] Fenêtre native : décorations système (macOS), thème clair/sombre hérité des thèmes existants, hide-to-tray au close (comportement barre de menus macOS), `LSUIElement` (pas d'icône Dock sous macOS).
- [x] Barre système native (Tauri tray) : icône à états (gris/vert/orange/rouge), menu (étiquette d'état — acquisition, « Ouvrir l'interface », « Quitter »), notifications natives (capteur perdu, envoi bloqué, **transition d'acquisition** — recording/pause/stopping — réauthentification requise). P19 : la bascule de séance est retirée ; la notification d'update reste hors périmètre.
- [x] Sidecar : spawné au lancement de la fenêtre (stderr/stdout redirigés vers les logs du sidecar), tué proprement à la sortie (tray quit / Cmd+Q / quit_app / ExitRequested) ; Discovery du port via `daemon.json` (même fichier, même schéma `{port,pid,started_at}`) ; repli si le sidecar meurt (bannière « démarrage… » via événements `sidecar:down`/`sidecar:up`, redémarrage avec backoff 1 s → 30 s cap). *Limite connue : un SIGTERM externe au shell ne tue pas le daemon (comme toute app native) ; les chemins de sortie gracieux tuent le sidecar.*
- [x] IPC (nouveaux — shell ↔ frontend) :
  - `get_sidecar_config() → { base_url, token }` — lu du fichier `daemon.json` + `control-token` (pid_alive vérifié) ; bloqué tant que le sidecar est absent (réponse d'erreur exploitable).
  - `show_window()` — focus/affiche la fenêtre (raccourci barre système).
  - `quit_app()` — arrête le sidecar proprement, sort.
  - `set_tray_state(state, label)` (extension : SPA → coque pour la barre système). P19 : plus de `sessionActive` — le tray suit l'acquisition.
- [~] Packaging : `.app` + `.dmg` (macOS, **non signé / non notarisé** — hors périmètre : pas de compte Apple Developer dans cette session) ; installateur Windows (NSIS/MSI) — non fait (hors périmètre Windows) ; scripts `packaging/` adaptés ; CI/release — non fait cette session.
- [ ] Codesign/notarisation : identiques aux P14/P15 — **hors périmètre** (pas de compte Apple Developer).
- [~] Icône de bundle persistante (`com.emgagent.desktop`), nom de produit (`productName` = « EMG Agent »), version issue de `pyproject.toml` via `build_tauri_macos.sh` (**mais** réduite à une copie statique dans `tauri.conf.json` : `version`/`productName` sont codés en dur — écart acceptable, `version`/`productName` ne sont pas injectés dynamiquement par pyproject).
- [x] Documenter l'ordre des builds : UI (Vite) → sidecar (Cargo) → Tauri (`tauri build`). *(Makefile + `packaging/build_sidecar_macos.sh` + AGENTS.md.)*

## Hors périmètre
- **Sidecar Rust inchangé** : aucun module `desktop/sensor-relay/src/` modifié pour P17 (hormis les retraits P19 : `/v1/session/*`, `/v1/markers/*`, logique d'orchestration de séance).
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
├── src/                              # Rust : cli, config, ble, adapters, pipeline,
│                                     #  acquisition (P19), outbox, uploader, agent_ws,
│                                     #  api, control — fondations intactes
│   └── ui/                           # (P12) dev navigateur ; non servi en production
└── packaging/
    ├── build_sidecar_macos.sh        # NOUVEAU — cargo → binaire sidecar (remplace build_macos.sh)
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
- `/v1/status` (état agrégé), `/v1/sensors/*`, `/v1/settings`, `/v1/auth/*`, `/v1/outbox`, `/v1/live` (WS), `/v1/events/ws` (WS). P19 : `/v1/session/*` et `/v1/markers/*` supprimés.
- Barrières : Host loopback, jeton Bearer temps constant, pas de CORS.
  - Origin : absent (non navigateur), http loopback (UI embarquée P12) ou
    `tauri://localhost` (origine du webview de la coque, ajoutée par le
    plugin HTTP Tauri à chaque requête — acceptée par le daemon P09/P17,
    voir `control/security.py`).

## Décisions à figer au démarrage de la feature
- **Tauri v2** (pas v1) : plugin ecosystem (tray, notification, shell, window-state), `capabilities/`, `beforeDevCommand`. macOS d'abord (macOS 13+), Windows x64 ensuite.
- **Frontend identique à P12** (React 18 + Vite + Tailwind + TypeScript + i18n FR/EN) : aucune réécriture fonctionnelle de l'UI ; bootstrap et configuration de l'API adaptés.
- **Rust reste l'unique interprète d'état** : la coque ne maintient pas de copie d'état du sidecar (status/acquisition/outbox) — elle poll via `/v1/status` et affiche.
- **Notifications** : plugin `notification` de Tauri (notifications natives). Triggers : transitions d'acquisition (recording/pause/stopping), capteur perdu, envoi bloqué, réauthentification requise. Pas de pilotage de séance dans la coque.
- **Sidecar = binaire Cargo embarqué** (`externalBin`) : binaire unique par plateforme (arm64/x86_64 macOS, x64 Windows) ; signature identique. Aucune réévaluation PyInstaller.
- **Dev** : `make dev` = `tauri dev` (hot reload) + sidecar lancé par le shell (mode dev : le sidecar vient du venv local, pas du binaire) ; le chemin navigateur (`emg-agent daemon` + page web) reste disponible en dev uniquement.
- **Fenêtre au démarrage** : ouverte (jamais cachée) — wizard P18 au premier lancement, sinon l'espace Capteurs (`/sensors`). Jamais de scan au démarrage : seul le backend et la connexion (sonde `/v1/status`) sont vérifiés pendant le lancement ; le couplage du capteur (scan + connexion) est volontaire et se fait dans l'espace Capteurs.

## Tâches
### Échafaudage (P17)
- [ ] Créer `desktop/sensor-relay-shell/` (Tauri v2, frontend React, TypeScript strict).
- [ ] Porter la SPA de `desktop/sensor-relay-ui/` (écrans, tests, i18n, thème) avec : fetch de l'API à partir de `lib/api.ts` (base_url + token injectés par IPC) — réécrire seulement `bootstrap()`, pas la logique métier.
- [ ] `lib/ipc.ts` : commandes `get_sidecar_config`, `show_window`, `quit_app`.
- [x] `lib/tray-logic.ts` : port des fonctions pures `trayStateFor`, `labelFor`, `acquisitionActive`, `ACTIVE_ACQUISITION_STATES` + `MenuController` (notifications) — tests portés et alignés.

### Coque Rust (`src-tauri/`)
- [x] `main.rs` : fenêtre, tray, notifications, spawn sidecar, IPC commands.
- [x] `sidecar.rs` : spawn/kill du sidecar (`sensor-relay daemon`, stderr/stdout redirigés), lecture `daemon.json`, backoff/repli si pas de sidecar, tuer au quit.
- [x] `capabilities/` : CSP strict (requêtes loopback `127.0.0.1` + WebSockets `ws://127.0.0.1`), fenêtre, notifications, IPC ; pas de droits excessifs.
- [x] `tauri.conf.json` : bundle (`.app` macOS), `LSUIElement` (pas de Dock, via Info.plist + bundle), icônes, `beforeDevCommand` (Vite). *(`.msi`/`.exe` Windows — non fait.)*

### Packaging & release (P17 — remplace P14/P15 packagings)
- [x] `packaging/build_sidecar_macos.sh` : cargo → binaire sidecar (arm64/x86_64 ; arm64 vérifié) ; test de l'artefact (démarrage + `/v1/status`) — vérifié en smoke (spawn + 200 + auth 401).
- [ ] `packaging/build_sidecar_windows.ps1` : idem (x64, NSIS/MSI) — **non fait** (hors périmètre Windows).
- [~] `packaging/build_tauri_macos.sh` : `tauri build` → `.app` + `.dmg` (via hdiutil — create-dmg non fiable en headless). `build_tauri_windows.ps1` — **non fait** (hors périmètre Windows).
- [ ] Signature/notarisation : mêmes outils que P14 — **hors périmètre** (pas de compte Apple Developer). CI (release sur `agent-v*`) — **non fait cette session**.
- [x] `make dev` (Tauri + sidecar dev → `make shell-dev`), `make bundle` (binaire + Tauri → `.app` + `.dmg`), `make check` (cargo + Tauri + SPA tests → `make check` inclut `shell-check`).
- [x] Documenter : ordre des builds (Makefile + AGENTS.md + README coque), commandes make — fait. **Désinstallation** : procédure documentée dans `documentation/desktop/release.md` (données conservées, LaunchAgent, Trousseau) — identique au `.app` de P14 (mêmes chemins de données).

### Découplage P12 (l'ancien chemin devient dev-only)
- [x] Le daemon conserve `/ui/` + `ui/static.py` pour la dev navigateur ; **non servi en production** (gardé derrière `EMGAGENT_DEV_MODE=1`, 404 sinon).
- [x] `emg-agent app` : conservé en dev — documenter comme dev-only est fait (README/AGENTS « dev-only » ; commentaire d'entrée CLI + `EMGAGENT_DEV_MODE=1`). Le CLI reste documenté mais aucun point de produit.

## Tests
- **Rust (`sensor-relay`)** : suite existante inchangée (`cargo test` — acquisition, outbox, agent_ws, pipeline, ble…) sauf les retraits P19.
- **Frontend SPA** : tests Vitest portés (47 tests : mêmes écrans + `SidecarBanner` + `tray-logic` miroir P12 + `setup-logic`). *Bootstrap IPC (`get_sidecar_config`) : test du contrat IPC absent — le hook est couvert par `api.test.ts` (rejet si non amorcé) ; le chemin d'injection réel est câblé dans `lib/api.ts` (bootstrap appelé à l'entrée de `main.tsx`).*
- **Rust/Tauri** :
  - tests unitaires de la coque (`main.rs`, `sidecar.rs` — génération de la commande, backoff, tuer au quit, refus si sidecar absent) ;
  - test du mirror de l'état du tray (`tray-logic.ts`) aligné sur les tests de `ui/app.py` — **fait** (15 cas, même vocabulaire que `tests/test_menu_controller_p12.py`).
- **E2E** : Playwright SPA (connexion → acquisition) — **non joué cette session** ; E2E de la fenêtre Tauri (tauri-driver, exige une session macOS GUI) — **non joué** (environnement headless).
- **Packaging** : test de l'artefact buildé (`make bundle`) — l'app s'ouvre (`open`), `status` répond (200 avec jeton, 401 sans), fenêtre affichée après spawn — **vérifié**. Fenêtre réellement visible : **non vérifiable en headless** (pas d'écran). Sidecar tué à la sortie : chemin de sortie gracieux (tray quit / Cmd+Q / quit_app) **non testé en GUI** (code vérifié + fuite connue SIGTERM externe documentée).
- **Checklist manuelle macOS** (Mac neuf) : **non jouée** (headless).

## Critères d'acceptation
- [~] Un coach installe le `.dmg` (**unsigned — non notarisé** — hors périmètre) et ouvre **la fenêtre native** (pas de navigateur, pas de localhost, pas de terminal). *Fenêtre affichée après spawn (visible:false → show) — non vérifiée par screenshot (headless).*
- [~] Au premier lancement : wizard P18 complet dans la fenêtre native (P18 implémenté) ; pas de terminal ni de navigateur. *Non joué en GUI.*
- [x] Sidecar inchangé : endpoints/contrats/authentification/états identiques (tests de contrat ouverts — `cargo test` et le reste de la suite).
- [~] Barre système native : icône à états, menu (« Ouvrir l'interface », « Démarrer/Arrêter », « Quitter »), notifications natives (capteur perdu, envoi bloqué, séance terminée) — **implémenté, non joué en GUI** (headless).
- [~] Sidecar tué proprement au quit (chemin gracieux implémenté, non testé en GUI) ; `daemon.json` lu sans échec (vérifié end-to-end) ; les logs restent dans le dossier utilisateur (inchangés).
- [~] `make check` passe (cargo + Tauri + SPA) ; `make bundle` produit un artefact (**non signé / non notarisé**).
- [x] `emg-agent app` n'apparaît plus dans la documentation produit (dev-only — README/AGENTS marquent dev-only).

## Points ouverts (à trancher au démarrage de P17)
- Tauri v1 vs v2 (recommandé v2).
- Empaqueter la SPA comme ressources Tauri vs servir par le sidecar (recommandé ressources — localhost jamais accessible à l'utilisateur final).
- Notifications en macOS : `notification` plugin (testé en réel — pas de faux vert).
- LaunchAgent (démarrage automatique) : reste dans le chemin Python (`platform/macos.py`) — le sidecar Rust ne le gère pas (reporté au chemin cargo, hors périmètre).
