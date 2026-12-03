# AGENTS.md — Conventions du module PC (sensor-relay)

À lire au début de CHAQUE session sur le module PC. Les règles Django de `backend/AGENTS.md` **ne s'appliquent pas** à `desktop/`.
Chaque feature a son fichier `desktop/sensor-relay/docs/PNN-*.md` : ne traiter que la feature demandée.

## Règles de travail

- Une session = une feature. Ne pas déborder sur les suivantes.
- Lire uniquement : ce fichier + `desktop/sensor-relay/docs/00-index.md` (section « Décisions d'architecture ») + le fichier de la feature.
- Ne pas modifier le backend ni `shared/protocol/` : si un écart est découvert, le signaler dans le compte rendu (section « À corriger côté backend »).
- Tests écrits en même temps que le code. Une feature n'est terminée que si `make check` passe.
- À la fin : cocher les tâches dans le fichier de la feature, puis donner un compte rendu court (décisions, écarts, points ouverts).
- Commits petits, Conventional Commits (`feat(agent): ...`).

## Stack

**Daemon (Rust)** : Rust 2021, tokio, axum (API de contrôle locale), reqwest (client backend, rustls), rusqlite (outbox SQLite), keyring (trousseau OS), serde/serde_json, toml, clap, tracing (logs structurés). Tests : `cargo test`. Qualité : `cargo check`/`clippy`, format standard du projet.

**Coque native (P17, nouveau)** : Tauri v2 (Rust) + React 18/Vite/Tailwind/TypeScript (SPA embarquée dans la coque). Le daemon Rust tourne en *sidecar* (binaire cargo, `externalBin`) — aucun métier dans la coque. Tests Rust : `cargo test` ; tests SPA : `npx vitest run`.

## Structure

```text
desktop/sensor-relay/
├── Cargo.toml  Cargo.lock  Makefile  AGENTS.md
├── docs/              # 00-index.md + P01…P18 (consignes de développement)
├── src/               # crate Rust (bin + lib, fichiers plats)
│   ├── main.rs        # CLI (daemon / version / doctor)
│   ├── lib.rs         # exports de la bibliothèque
│   ├── api.rs         # API locale axum (routes, SSE, statics /ui/ dev)
│   ├── auth.rs  backend.rs  config.rs  core.rs  error.rs
│   ├── events.rs  logging.rs  orchestrator.rs  outbox.rs
│   ├── paths.rs  pipeline.rs  prep.rs  types.rs
│   ├── uploader.rs  adapters.rs  device_manager.rs (via adapters.rs)
│   └── ...            # auth, outbox, pipeline, SSE = modules 1:1 du contrat
├── openapi-local.yaml # contrat API locale (P09)
├── static/            # UI React copiée par make build-ui (dev-only)
└── packaging/         # build_sidecar_macos.sh + build_tauri_macos.sh (P17)

desktop/sensor-relay-ui/    # (P12) UI React embarquée servie par le daemon en dev
desktop/sensor-relay-shell/ # (P17) coque Tauri
├── src/                      # SPA (React)
├── src-tauri/                # Rust : fenêtre, tray, notifications, spawn sidecar
└── dist/                     # build Vite → assets embarqués
```

**Découplages de coque vs daemon (P17)** — à respecter dans toutes les features :
- Le daemon Rust n'est **jamais** importé par la coque : elle spawne la commande `sensor-relay daemon` et consomme l'API locale.
- La coque ne contient **aucune** logique métier : pas de capteur, pas de séance, pas d'outbox, pas de backend. Elle poll `/v1/status`, affiche, et appelle les endpoints existants.
- Les fonctions pures d'état/tray (`tray_state_for`, `label_for`, `session_active`…) sont portées en TypeScript dans `src/lib/tray-logic.ts` — jamais réimplémentées à la main côté Rust.

## Règles de code

- **Aucune perte silencieuse de données** : toute perte (capteur, file pleine, rejet serveur) est comptée, journalisée, exposée dans le statut et déclarée au backend (`dropped_samples`).
- **Écrire avant d'envoyer** : un bloc est persisté dans l'outbox avant tout envoi ; il n'est supprimé qu'après accusé et vérification de fin de séance.
- Les timestamps d'acquisition viennent du compteur d'échantillons / de l'horloge monotone, jamais de l'heure d'arrivée d'un paquet quand mieux existe.
- Aucun secret en clair : jetons dans le trousseau de l'OS (`keyring`). Les logs ne contiennent **jamais** d'échantillons, de jetons ni d'en-têtes d'autorisation.
- Tout code dépendant de l'OS vit dans `paths.rs` (chemins OS) ou dans un adaptateur capteur. Pas de chemins en dur (`/Users`, `~/Library`) ailleurs.
- Chaque capteur = un profil + un parser pur (`bytes → frames`) + un transport. Le reste du code ne connaît jamais le modèle de capteur.
- Code asynchrone : pas d'appel bloquant dans la boucle tokio (SQLite, série, disque via exécuteur/thread).
- `cargo check`/`cargo test` doivent passer ; aucune règle d'exception.

## Marqueurs de tests

Les tests Rust sont dans le même fichier source (`#[cfg(test)]`) ou en `src/tests.rs` ; pas de marqueur — `cargo test` trie lui-même par module.

## Commandes (Makefile, dans `desktop/sensor-relay/`)

| Commande | Rôle |
|---|---|
| `make build` | `cargo build --locked` |
| `make test` | `cargo test` |
| `make check` | build + test + UI + coque Tauri |
| `make run` | `cargo run -- daemon` |
| `make doctor` | diagnostic de l'installation |
| `make build-ui` | copie l'UI dans `static/` (servie en dev sous `/ui/`) |
| `make shell-check` | coque Tauri (P17) : tsc + lint + vitest + cargo test |
| `make shell-dev` | coque Tauri en dev (sidecar Rust + `tauri dev`) |
| `make bundle` | artefact macOS P17 (UI → sidecar Rust → Tauri → `.app` + `.dmg`, unsigned) |
